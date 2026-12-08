import { createCipheriv, createECDH, createHmac, createPrivateKey, hkdfSync, randomBytes, sign } from "node:crypto";

export function allowedPushEndpoint(endpoint: string): boolean {
  if (endpoint.length > 2048) return false;
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && !u.hash &&
      (u.hostname === "fcm.googleapis.com" || u.hostname === "android.googleapis.com" ||
       u.hostname === "updates.push.services.mozilla.com" || u.hostname === "web.push.apple.com" ||
       u.hostname.endsWith(".push.apple.com"));
  } catch { return false; }
}
function keyPair() {
  const secret = process.env.ENCRYPTION_KEY;
  if (!secret || secret.length < 32) throw new Error("Push no configurado");
  // Domain-separated deterministic key, stable across CRM restarts. Never exposed.
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(createHmac("sha256", secret).update("valle-crm-vapid-v1").digest());
  return ecdh;
}
export function pushPublicKey() { return keyPair().getPublicKey().toString("base64url"); }
export function validPushKeys(p256dh: string, auth: string) {
  if (!/^[A-Za-z0-9_-]{87}$/.test(p256dh) || !/^[A-Za-z0-9_-]{22}$/.test(auth)) return false;
  try { const e = createECDH("prime256v1"); e.generateKeys(); e.computeSecret(Buffer.from(p256dh,"base64url")); return true; } catch { return false; }
}
const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
export function encryptPushPayload(p256dh: string, auth: string, payload: object) {
  const receiver = Buffer.from(p256dh,"base64url");
  const sender = createECDH("prime256v1"); sender.generateKeys();
  const pub = sender.getPublicKey(), salt = randomBytes(16);
  const shared = sender.computeSecret(receiver);
  const ikm = Buffer.from(hkdfSync("sha256",shared,Buffer.from(auth,"base64url"),
    Buffer.concat([Buffer.from("WebPush: info\0"),receiver,pub]),32));
  const cek = Buffer.from(hkdfSync("sha256",ikm,salt,Buffer.from("Content-Encoding: aes128gcm\0"),16));
  const nonce = Buffer.from(hkdfSync("sha256",ikm,salt,Buffer.from("Content-Encoding: nonce\0"),12));
  const body = Buffer.concat([Buffer.from(JSON.stringify(payload)),Buffer.from([2])]);
  if (body.length > 3000) throw new Error("Push demasiado largo");
  const cipher = createCipheriv("aes-128-gcm",cek,nonce);
  const header = Buffer.alloc(5); header.writeUInt32BE(4096); header[4]=pub.length;
  return Buffer.concat([salt,header,pub,cipher.update(body),cipher.final(),cipher.getAuthTag()]);
}
export async function sendPush(device: {endpoint:string;p256dh:string;auth_key:string}, payload: object) {
  if (!allowedPushEndpoint(device.endpoint) || !validPushKeys(device.p256dh,device.auth_key)) return 410;
  const key = keyPair(), pub = key.getPublicKey();
  const signer = createPrivateKey({format:"jwk",key:{kty:"EC",crv:"P-256",
    x:pub.subarray(1,33).toString("base64url"), y:pub.subarray(33,65).toString("base64url"),
    d:key.getPrivateKey().toString("base64url")}});
  const input = b64({typ:"JWT",alg:"ES256"})+"."+b64({aud:new URL(device.endpoint).origin,
    exp:Math.floor(Date.now()/1000)+3600,sub:"https://crm.valleautomotores.tech"});
  const jwt = input+"."+sign("sha256",Buffer.from(input),{key:signer,dsaEncoding:"ieee-p1363"}).toString("base64url");
  const body = encryptPushPayload(device.p256dh,device.auth_key,payload);
  const response = await fetch(device.endpoint,{method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),
    headers:{Authorization:"vapid t="+jwt+", k="+pub.toString("base64url"),TTL:"300",
      Urgency:"high","Content-Encoding":"aes128gcm","Content-Type":"application/octet-stream"},
    body:new Uint8Array(body)});
  return response.status;
}
