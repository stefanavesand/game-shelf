import {createIdentity} from '../core/identity.js';
import {createGoogleAuth,isGoogleReturn} from '../core/google-auth.js';

// Supabase session details and Google UI flow stay inside this adapter.
export function createGoogleIdentityProvider({auth,...options}={}){
 auth??=createIdentity(options);
 const flow=createGoogleAuth({identity:auth,...options});
 return {
  id:'google',label:'Google',requiresInternet:true,
  profile:()=>flow.profile(),
  async authenticate(options){const session=await auth.identity(options);return {profile:flow.profile(),credentials:{access_token:session.access_token}};},
  isReturn:isGoogleReturn,start:href=>flow.start(href),finish:(href,clean)=>flow.finish(href,clean),signOut:()=>flow.signOut()
 };
}
