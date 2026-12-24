import test from 'node:test';
import assert from 'node:assert/strict';
import {createRecovery} from '../../play/core/recovery.js';
test('temporary errors back off, cap and reset after recovery',()=>{
 let now=0;const r=createRecovery({now:()=>now});
 for(const delay of [1000,2000,4000,8000,16000,30000,30000]){r.failed({code:'NETWORK_UNAVAILABLE'});assert.equal(r.remaining(),delay);now+=delay;assert.equal(r.remaining(),0);}
 r.succeeded();r.failed({code:'STORAGE_FAILURE',message:'Storage unavailable'});assert.equal(r.remaining(),1000);
 r.failed({code:'BOT_FAILURE'});assert.equal(r.remaining(),2000);
});
test('automatic recovery excludes identity, incompatible and damaged saves',()=>{
 const r=createRecovery();for(const code of ['AUTH_REQUIRED','AUTH_CHANGED','UNSUPPORTED_VERSION','INVALID_SAVE','PROTOCOL_ERROR'])assert.equal(r.allowed({code}),false);
 assert.equal(r.allowed({code:'STORAGE_FAILURE',message:'The saved game failed its integrity check.'}),false);
});
