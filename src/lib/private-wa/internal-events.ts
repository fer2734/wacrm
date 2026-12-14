const internalKinds=new Set(["e2e_notification","notification_template","notification","gp2","protocol","revoked","ciphertext","call_log","unknown","pinned_message","message_history_notice","biz_content_placeholder","group-history"]);
export const PRIVATE_INTERNAL_KINDS_FILTER="(e2e_notification,notification_template,notification,gp2,protocol,revoked,ciphertext,call_log,unknown,pinned_message,message_history_notice,biz_content_placeholder,group-history)";
export const isPrivateInternalEvent=(kind:string)=>internalKinds.has(kind);
