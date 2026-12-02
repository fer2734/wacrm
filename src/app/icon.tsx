import { ImageResponse } from "next/og";

// Messaging favicon. Next.js automatically registers this route in the head.
export const runtime = "edge";
export const size = { width: 64, height: 64 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div style={{ width:"100%", height:"100%", display:"flex", alignItems:"center", justifyContent:"center", background:"#087DD5", borderRadius:14 }}>
        <svg width="48" height="48" viewBox="0 0 48 48">
          <path fill="#ffffff" d="M24 6C12.4 6 5 13.4 5 23c0 5.1 2.2 9.4 6 12.6L8 43l10-4.4c1.9.5 3.9.8 6 .8 11.6 0 19-7.4 19-16.4S35.6 6 24 6Z"/>
          <circle cx="15" cy="23" r="2.8" fill="#087DD5"/>
          <circle cx="24" cy="23" r="2.8" fill="#087DD5"/>
          <circle cx="33" cy="23" r="2.8" fill="#087DD5"/>
        </svg>
      </div>
    ),
    { ...size },
  );
}
