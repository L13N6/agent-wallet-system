'use strict';
const {assertDistinctRemoteCredentials}=require('./auth-credentials');
function pathOf(event){
 const raw=event?.rawPath||event?.path||'/';
 try{const url=new URL(String(raw),'https://agent-wallet.invalid');if(url.origin!=='https://agent-wallet.invalid')return '/';return url.pathname;}
 catch(_){return '/';}
}
function isPathWithin(path,prefix){return path===prefix||path.startsWith(prefix+'/');}
function unavailable(message){
 return {statusCode:503,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store, max-age=0',pragma:'no-cache','x-content-type-options':'nosniff','referrer-policy':'no-referrer'},body:JSON.stringify({error:message})};
}
/**
 * The read, agent, and execution credentials must be different. The router does
 * not prove a host platform's approval decision; the host runtime must enforce its
 * required approval gate before invoking a state-changing tool.
 */
function createRemoteApiHandler({readHandler,agentTransactionHandler,ownerApprovalHandler,conversationReplyHandler}){
 for(const [name,handler]of Object.entries({readHandler,agentTransactionHandler})){
  if(typeof handler!=='function')throw new TypeError(name+' must be a handler function');
 }
 if(ownerApprovalHandler!==undefined&&typeof ownerApprovalHandler!=='function')throw new TypeError('ownerApprovalHandler must be a handler function when provided');
 if(conversationReplyHandler!==undefined&&typeof conversationReplyHandler!=='function')throw new TypeError('conversationReplyHandler must be a handler function when provided');
 assertDistinctRemoteCredentials(readHandler,agentTransactionHandler);
 return async function remoteApiHandler(event={}){
  const path=pathOf(event);
  if(isPathWithin(path,'/v1/transaction-intents'))return agentTransactionHandler(event);
  if(isPathWithin(path,'/v1/owner/transaction-intents'))return ownerApprovalHandler?ownerApprovalHandler(event):unavailable('Owner approval endpoint is not configured');
  if(isPathWithin(path,'/v1/owner/conversation-replies'))return conversationReplyHandler?conversationReplyHandler(event):unavailable('Authenticated conversation approval endpoint is not configured');
  return readHandler(event);
 };
}
module.exports={createRemoteApiHandler};
