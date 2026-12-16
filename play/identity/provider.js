import {PlayError} from '../core/errors.js';

// A provider owns credentials; game/session code only consumes stable profiles.
export function requireProfile(profile){
 if(!profile||typeof profile.id!=='string'||!profile.id||typeof profile.name!=='string'||!profile.name.trim())throw new PlayError('AUTH_REQUIRED','Choose a player identity to play.');
 return {id:profile.id,name:profile.name,email:profile.email||''};
}
export function createSessionIdentity(provider){
 if(typeof provider?.profile!=='function'||typeof provider?.authenticate!=='function')throw new TypeError('An identity provider requires profile and authenticate methods.');
 return {
  savedIdentity(){const p=provider.profile();return p?{user:requireProfile(p)}:null;},
  async identity(options){const prior=requireProfile(provider.profile()),session=await provider.authenticate(options);const p=requireProfile(session?.profile);if(prior.id!==p.id||provider.profile()?.id!==prior.id)throw new PlayError('AUTH_CHANGED','Your player identity changed. The original move has been kept.');return {...session.credentials,user:p};}
 };
}
