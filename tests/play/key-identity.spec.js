import {test,expect} from '@playwright/test';
const root='/game-shelf/play/';

test('key identity survives browser reload and restores into independent browser storage',async({browser,page})=>{
 const vaultName='key-identity-browser-'+Date.now();
 await page.goto(root+'#home');
 const created=await page.evaluate(async({root,vaultName})=>{
  const {createKeyIdentityProvider}=await import(root+'identity/keys.js'),{createIdentityVault}=await import(root+'identity/vault.js');
  const provider=await createKeyIdentityProvider({vault:createIdentityVault({name:vaultName})});
  await provider.enroll('Alice');await provider.rename('Captain Alice');return provider.publicIdentity();
 },{root,vaultName});
 await page.reload();
 const saved=await page.evaluate(async({root,vaultName})=>{
  const {createKeyIdentityProvider}=await import(root+'identity/keys.js'),{createIdentityVault}=await import(root+'identity/vault.js');
  const provider=await createKeyIdentityProvider({vault:createIdentityVault({name:vaultName})});
  const profile=provider.publicIdentity(),backup=await provider.exportBackup('browser test backup password');
  await provider.signOut();const signedOut=provider.profile();await provider.start();return {profile,backup,signedOut,reopened:provider.profile()};
 },{root,vaultName});
 expect(saved.profile).toEqual(created);expect(saved.signedOut).toBeNull();expect(saved.reopened.id).toBe(created.id);
 const context=await browser.newContext();
 try{
  const other=await context.newPage();await other.goto(root+'#home');
  const restored=await other.evaluate(async({root,vaultName,backup})=>{
   const {createKeyIdentityProvider}=await import(root+'identity/keys.js'),{createIdentityVault}=await import(root+'identity/vault.js');
   const provider=await createKeyIdentityProvider({vault:createIdentityVault({name:vaultName})});
   const initiallyEmpty=provider.profile()===null;await provider.restoreBackup(backup,'browser test backup password');
   const {signPeerMessage,createChallengeVerifier}=await import(root+'network/signed-message.js');
   const publicIdentity=provider.publicIdentity(),verifier=createChallengeVerifier({localId:publicIdentity.id,context:'browser-test',purpose:'presence'}),nonce=await verifier.issue(publicIdentity);
   const reply=await signPeerMessage(provider,{to:publicIdentity.id,context:'browser-test',purpose:'presence',challenge:nonce,payload:{online:true}});
   const accepted=await verifier.accept(reply),replayed=await verifier.accept(reply);
   return {initiallyEmpty,profile:publicIdentity,accepted:accepted?.payload,replayed};
  },{root,vaultName,backup:saved.backup});
  expect(restored.initiallyEmpty).toBe(true);expect(restored.profile).toEqual(created);expect(restored.accepted).toEqual({online:true});expect(restored.replayed).toBeNull();
 }finally{await context.close();}
});
