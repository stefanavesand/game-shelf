import test from 'node:test';
import assert from 'node:assert/strict';
import {createKeyIdentityProvider} from '../../play/identity/keys.js';
import {createIdentityVault} from '../../play/identity/vault.js';
import {base64url,decode,keyId,checkRecord} from '../../play/identity/crypto.js';
import {createSessionIdentity} from '../../play/identity/provider.js';
import {createChallengeVerifier,signPeerMessage,verifyPeerMessage} from '../../play/network/signed-message.js';
import {createLocks} from '../relay/fake-relay.js';

let vaultId=0;
function memoryVault(){let value=null,fail=false;return {lockName:'test-key-vault-'+(++vaultId),async load(){return structuredClone(value);},async save(next){if(fail)throw Error('Storage unavailable');value=structuredClone(next);},failWrites:()=>{fail=true;},raw:()=>structuredClone(value)};}
async function player(name){const vault=memoryVault(),locks=createLocks(),provider=await createKeyIdentityProvider({vault,locks});await provider.enroll(name);return {vault,locks,provider};}
const password='a long test-only backup passphrase';

test('enrollment persists a stable key identity, restores across provider instances and signs offline',async()=>{
 const {vault,locks,provider}=await player('Alice'),p=provider.profile(),pub=provider.publicIdentity();
 assert.match(p.id,/^gskey1:[A-Za-z0-9_-]{43}$/);assert.equal(pub.id,await keyId(pub.publicKey));assert(!('privateKey' in pub));assert(!('credentials' in await provider.authenticate()));
 const reopened=await createKeyIdentityProvider({vault,locks});assert.deepEqual(reopened.profile(),p);
 const key=await crypto.subtle.importKey('raw',decode(pub.publicKey),{name:'Ed25519'},false,['verify']),bytes=new TextEncoder().encode('offline identity');assert(await crypto.subtle.verify('Ed25519',key,await reopened.sign(bytes),bytes));
 await reopened.rename('Captain Alice');assert.equal(reopened.profile().id,p.id);assert.equal(reopened.profile().name,'Captain Alice');
 await assert.rejects(reopened.enroll('Another'),e=>e.code==='IDENTITY_EXISTS');
 const bridge=createSessionIdentity(reopened);assert.equal((await bridge.identity()).user.id,p.id);assert.equal(reopened.requiresInternet,false);
});
test('sign-out retains key material, prevents signing, and reopening keeps the same identity',async()=>{
 const {provider,vault,locks}=await player('Alice'),before=provider.publicIdentity();await provider.signOut();assert.equal(provider.profile(),null);assert(vault.raw().privateKey);await assert.rejects(provider.sign(new Uint8Array([1])),e=>e.code==='AUTH_REQUIRED');
 const reopened=await createKeyIdentityProvider({vault,locks});assert.equal(reopened.profile(),null);await reopened.start();assert.equal(reopened.profile().id,before.id);assert.equal(reopened.publicIdentity().publicKey,before.publicKey);
});
test('encrypted backup restores the same identity on a separate installation and signs for the same public key',async()=>{
 const {provider,vault}=await player('Alice'),backup=await provider.exportBackup(password),data=JSON.parse(backup),rawPrivate=base64url(await crypto.subtle.exportKey('pkcs8',vault.raw().privateKey));
 assert.equal(data.cipher,'AES-256-GCM');assert(!backup.includes(provider.publicIdentity().publicKey));assert(!backup.includes('privateKey'));assert(!backup.includes(rawPrivate));
 const restored=await createKeyIdentityProvider({vault:memoryVault(),locks:createLocks()});await restored.restoreBackup(backup,password);assert.deepEqual(restored.publicIdentity(),provider.publicIdentity());
 const bytes=new TextEncoder().encode('same account, different installation');assert.deepEqual(await restored.sign(bytes),await provider.sign(bytes));
});
test('wrong passwords, tampering, unsupported KDF work and another existing identity never overwrite the vault',async()=>{
 const a=await player('Alice'),b=await player('Bob'),backup=await a.provider.exportBackup(password),before=b.provider.publicIdentity();
 await assert.rejects(b.provider.restoreBackup(backup,'a different password'),e=>e.code==='INVALID_BACKUP');
 await assert.rejects(b.provider.restoreBackup(backup,password),e=>e.code==='IDENTITY_EXISTS');
 const altered=JSON.parse(backup);altered.ciphertext=altered.ciphertext.slice(0,-8)+'AAAAAAAA';await assert.rejects(b.provider.restoreBackup(JSON.stringify(altered),password),e=>e.code==='INVALID_BACKUP');
 altered.iterations=2147483647;await assert.rejects(b.provider.restoreBackup(JSON.stringify(altered),password),e=>e.code==='INVALID_BACKUP');assert.deepEqual(b.provider.publicIdentity(),before);
 await assert.rejects(a.provider.exportBackup('short'),e=>e.code==='INVALID_PASSWORD');
});
test('failed persistence never activates an unsaved identity and concurrent enrollment produces one identity',async()=>{
 const vault=memoryVault(),locks=createLocks(),first=await createKeyIdentityProvider({vault,locks}),second=await createKeyIdentityProvider({vault,locks});
 const results=await Promise.allSettled([first.enroll('First'),second.enroll('Second')]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.code,'IDENTITY_EXISTS');
 const broken=memoryVault();broken.failWrites();const p=await createKeyIdentityProvider({vault:broken,locks});await assert.rejects(p.enroll('Unsaved'),/Storage unavailable/);assert.equal(p.profile(),null);assert.equal(broken.raw(),null);
});
test('unreadable saved identities fail closed instead of creating replacements',async()=>{
 const vault=memoryVault();await vault.save({schema:'unsupported'});await assert.rejects(createKeyIdentityProvider({vault,locks:createLocks()}),e=>e.code==='INVALID_IDENTITY');assert.deepEqual(vault.raw(),{schema:'unsupported'});
 const a=await player('Alice'),b=await player('Bob'),record=a.vault.raw();record.privateKey=b.vault.raw().privateKey;await a.vault.save(record);await assert.rejects(a.provider.authenticate(),e=>e.code==='INVALID_IDENTITY');
});
test('another window signing out or changing identity is detected before signing',async()=>{
 const a=await player('Alice'),second=await createKeyIdentityProvider({vault:a.vault,locks:a.locks});await second.signOut();await assert.rejects(a.provider.sign(new Uint8Array([1])),e=>e.code==='AUTH_REQUIRED');assert.equal(await a.provider.refresh(),null);
 await second.start();await a.provider.refresh();const b=await player('Bob');await a.vault.save(b.vault.raw());await assert.rejects(a.provider.sign(new Uint8Array([1])),e=>e.code==='AUTH_CHANGED');
});
test('backup salt and nonce are fresh, and invalid encodings are rejected',async()=>{
 const {provider}=await player('Alice'),a=JSON.parse(await provider.exportBackup(password)),b=JSON.parse(await provider.exportBackup(password));assert.notEqual(a.salt,b.salt);assert.notEqual(a.iv,b.iv);assert.notEqual(a.ciphertext,b.ciphertext);
 for(const value of ['not+url/base64','ab=','a','!!!!'])assert.throws(()=>decode(value));
});
test('IndexedDB vault reports unavailable storage without manufacturing a profile',async()=>{
 const vault=createIdentityVault({indexedDB:null});await assert.rejects(vault.load(),e=>e.code==='STORAGE_FAILURE');
});
test('signed peer messages bind sender, recipient, context, purpose, payload and receiver nonce',async()=>{
 const a=await player('Alice'),b=await player('Bob'),peer=a.provider.publicIdentity(),localId=b.provider.profile().id,context='friends/alice-bob',purpose='presence',challenge=base64url(crypto.getRandomValues(new Uint8Array(32)));
 const message=await signPeerMessage(a.provider,{to:localId,context,purpose,challenge,payload:{online:true}}),options={peer,localId,context,purpose,challenge};
 assert.deepEqual(await verifyPeerMessage(message,options),{from:peer.id,payload:{online:true}});
 for(const field of ['from','to','context','purpose','challenge','signature'])assert.equal(await verifyPeerMessage({...message,[field]:'altered'},options),null);
 assert.equal(await verifyPeerMessage({...message,payload:{online:false}},options),null);
 assert.equal(await verifyPeerMessage({...message,unsignedExtra:'malicious metadata'},options),null);
 assert.equal(await verifyPeerMessage(message,{...options,peer:{...peer,publicKey:b.provider.publicIdentity().publicKey}}),null);
});
test('receiver nonce accepts exactly one fresh reply, including concurrent replay, with independent clocks',async()=>{
 let now=100;const a=await player('Alice'),b=await player('Bob'),peer=a.provider.publicIdentity(),localId=b.provider.profile().id;
 const verifier=createChallengeVerifier({localId,context:'room-1',purpose:'rpc',clock:()=>now,ttlMs:1000}),challenge=await verifier.issue(peer);
 const message=await signPeerMessage(a.provider,{to:localId,context:'room-1',purpose:'rpc',challenge,payload:{value:1}});
 const bad={...message,payload:{value:2}};assert.equal(await verifier.accept(bad),null);assert.equal(verifier.pendingCount(),1);
 const results=await Promise.all([verifier.accept(message),verifier.accept(message)]);assert.equal(results.filter(Boolean).length,1);assert.equal(await verifier.accept(message),null);
 const expired=await verifier.issue(peer),late=await signPeerMessage(a.provider,{to:localId,context:'room-1',purpose:'rpc',challenge:expired,payload:{value:1}});now+=1000;assert.equal(await verifier.accept(late),null);
});
test('verifiers reject another context, cancelled challenges and unsolicited messages; pending work is bounded',async()=>{
 const a=await player('Alice'),b=await player('Bob'),peer=a.provider.publicIdentity(),localId=b.provider.profile().id,v=createChallengeVerifier({localId,context:'room-1',purpose:'rpc',maxPending:1});
 const nonce=await v.issue(peer);await assert.rejects(v.issue(peer),e=>e.code==='TOO_MANY_CHALLENGES');const message=await signPeerMessage(a.provider,{to:localId,context:'room-2',purpose:'rpc',challenge:nonce,payload:{}});assert.equal(await v.accept(message),null);v.cancel(nonce);assert.equal(v.pendingCount(),0);assert.equal(await v.accept(message),null);await v.issue(peer);v.clear();assert.equal(v.pendingCount(),0);
});
