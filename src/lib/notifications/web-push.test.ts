import {describe,it,expect} from "vitest";
import {createECDH,createDecipheriv,hkdfSync,randomBytes} from "node:crypto";
import {allowedPushEndpoint,encryptPushPayload,validPushKeys} from "./web-push";
describe("Web Push",()=>{
  it("restricts destination hosts and blocks redirects to arbitrary services",()=>{
    expect(allowedPushEndpoint("https://fcm.googleapis.com/fcm/send/token")).toBe(true);
    for(const u of ["http://fcm.googleapis.com/x","https://fcm.googleapis.com.evil.test/x","https://127.0.0.1/x","https://user@fcm.googleapis.com/x","https://fcm.googleapis.com:8080/x"])expect(allowedPushEndpoint(u)).toBe(false);
  });
  it("encrypts a single RFC8291 record that the receiver decrypts",()=>{
    const receiver=createECDH("prime256v1");receiver.generateKeys();
    const auth=randomBytes(16),pub=receiver.getPublicKey();
    expect(validPushKeys(pub.toString("base64url"),auth.toString("base64url"))).toBe(true);
    const payload={title:"Valle",href:"/inbox?c=1"};
    const record=encryptPushPayload(pub.toString("base64url"),auth.toString("base64url"),payload);
    const salt=record.subarray(0,16),sender=record.subarray(21,86);
    const ikm=Buffer.from(hkdfSync("sha256",receiver.computeSecret(sender),auth,Buffer.concat([Buffer.from("WebPush: info\0"),pub,sender]),32));
    const cek=Buffer.from(hkdfSync("sha256",ikm,salt,Buffer.from("Content-Encoding: aes128gcm\0"),16));
    const nonce=Buffer.from(hkdfSync("sha256",ikm,salt,Buffer.from("Content-Encoding: nonce\0"),12));
    const d=createDecipheriv("aes-128-gcm",cek,nonce);d.setAuthTag(record.subarray(-16));
    const plain=Buffer.concat([d.update(record.subarray(86,-16)),d.final()]);
    expect(plain.at(-1)).toBe(2);expect(JSON.parse(plain.subarray(0,-1).toString())).toEqual(payload);
  });
});
