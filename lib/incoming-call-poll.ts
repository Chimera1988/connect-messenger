export const CALL_POLL_FAST_MS=2400;
const CALL_POLL_IDLE_MS=12000;
const CALL_HEARTBEAT_FRESH_MS=37500;

// Realtime speeds up delivery but isn't guaranteed. Only a recently proven
// subscription is allowed to slow its REST safety net.
export function createIncomingCallPoll(){
  let subscribed=false,proofAt=-Infinity,lastStarted=-Infinity;
  let running=false,urgentQueued=false;
  const invalidate=()=>{proofAt=-Infinity;};
  return {
    invalidate,
    channel(status:string,now:number){
      subscribed=status==='SUBSCRIBED';
      proofAt=subscribed?now:-Infinity;
    },
    heartbeat(status:string,now:number){
      if(status==='ok'&&subscribed)proofAt=now;
      else if(status==='error'||status==='timeout'||status==='disconnected')invalidate();
    },
    due(now:number,socketOpen:boolean,callBusy:boolean){
      const healthy=subscribed&&socketOpen&&now>=proofAt&&now-proofAt<=CALL_HEARTBEAT_FRESH_MS;
      return callBusy||!healthy||now-lastStarted>=CALL_POLL_IDLE_MS;
    },
    begin(now:number,urgent=false){
      if(running){if(urgent)urgentQueued=true;return false;}
      running=true;lastStarted=now;return true;
    },
    finish(){
      running=false;
      const followUp=urgentQueued;urgentQueued=false;return followUp;
    },
  };
}
