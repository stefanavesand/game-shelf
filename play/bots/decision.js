import {PLANNER_POLICY,validateMemory,supportedPolicy} from './contract.js';
const freeze=v=>{if(v&&typeof v==='object'){Object.freeze(v);for(const x of Object.values(v))freeze(x);}return v;};
export async function botProfile(view){const level=view.seats.find(s=>s.id===view.you)?.level||'standard';return level==='easy'?import('./easy-profile.js'):level==='hard'?import('./hard-profile.js'):import('./profile.js');}
export async function decideBot(view,memory=null,policy=PLANNER_POLICY,includeGoal=false){
 if(!supportedPolicy(policy))throw Error('Unsupported bot policy.');
 const {profile,profileHash}=await botProfile(view);validateMemory(memory,view,profileHash,policy);
 const {decision}=await import('./policies/purchase-policy.js'),result=decision(freeze(view),profile.parameters,0,memory?freeze(memory.data):null);
 const next={schemaVersion:1,policyVersion:policy,profileHash,gameId:view.id,actor:view.you,engineVersion:view.engineVersion,lastRevision:view.revision,data:result.memory};validateMemory(next,view,profileHash,policy);
 let goalChoices;
 if(typeof includeGoal==='object'&&view.state.game.phase==='main'&&!view.offer){
  const me=view.state.players.players.find(player=>player.id===view.you);
  const plan=result.diagnostics?.plan;
  if(plan&&(includeGoal.key||me.victoryPoints>=6)){
   const {generateGoals}=await import('./policies/shared-plan-policy.js');
   const generated=generateGoals(view,profile.parameters).goals;
   const portable=goal=>({...goal,eta:Number.isFinite(goal.eta)?goal.eta:null});
   if(includeGoal.key)goalChoices=generated.filter(goal=>goal.key===includeGoal.key).map(portable);
   else goalChoices=[portable(plan),...['city','settlement','development']
    .filter(kind=>kind!==plan.kind).map(kind=>generated.find(goal=>goal.kind===kind)).filter(Boolean).map(portable)];
  }
 }
 const plan=includeGoal?result.diagnostics?.plan:null;
 const goal=plan?{kind:plan.kind,cost:plan.cost,route:plan.route,vertex:plan.vertex}:null;
 return {action:result.action,memory:next,...(includeGoal?{goal}:{}),...(goalChoices?{goalChoices}:{})};
}
