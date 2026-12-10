(()=>{"use strict";
const $=id=>document.getElementById(id);
const set=(id,msg)=>{const el=$(id);if(el)el.textContent=msg;};
const secure=window.isSecureContext;
const bluetooth=$("nexusBluetoothScan"),nfcWrite=$("nexusNfcWrite"),nfcRead=$("nexusNfcRead"),wired=$("nexusWiredCheck");
if(bluetooth){
 const supported=!!(navigator.bluetooth&&navigator.bluetooth.requestDevice);
 set("nexusBluetoothStatus",supported?"Bluetooth discovery is available in this browser. Select a nearby device when prompted.":"Web Bluetooth discovery is not supported here. Try a supported desktop Chromium browser; iPhone/iPad browsers generally do not expose this API.");
 bluetooth.disabled=!supported||!secure;
 bluetooth.addEventListener("click",async()=>{
  set("nexusBluetoothStatus","Opening the browser's nearby-device chooser…");
  try{
   const device=await navigator.bluetooth.requestDevice({acceptAllDevices:true});
   set("nexusBluetoothStatus",device.name?"Found: "+device.name+". Discovery succeeded; use NEXUS pairing to establish the actual session.":"A nearby Bluetooth device was selected. Discovery succeeded; no Bluetooth data tunnel was created.");
  }catch(e){set("nexusBluetoothStatus",e.name==="NotFoundError"?"No device selected.":e.name==="SecurityError"?"Bluetooth permission was blocked by the browser.":e.message||"Bluetooth discovery was cancelled.");}
 });
}
const nfcSupported=!!("NDEFReader" in window);
if(nfcWrite)nfcWrite.disabled=!secure||!nfcSupported;
if(nfcRead)nfcRead.disabled=!secure||!nfcSupported;
if(!nfcSupported){set("nexusNfcStatus","Web NFC is unavailable in this browser/device. It is mainly supported by compatible Android Chrome devices; use QR or manual code exchange instead.");}
function syncCode(code){
 const clean=String(code||"").match(/\d{6}/)?.[0];
 if(!clean)return false;
 const field=$("nexusNfcCode");if(field)field.value=clean;
 const join=$("joinCode");if(join)join.value=clean;
 const modal=$("modal");if(modal)modal.hidden=false;
 set("nexusNfcStatus","Pairing code received. Review it, then submit it in the normal NEXUS pairing dialog.");
 return true;
}
nfcWrite?.addEventListener("click",async()=>{
 const code=$("nexusNfcCode")?.value.trim()||$("pairCode")?.textContent.trim();
 if(!/^\d{6}$/.test(code||"")){set("nexusNfcStatus","Enter the six-digit code shown in the NEXUS pairing window first.");return;}
 try{const writer=new NDEFReader();await writer.write({records:[{recordType:"text",data:"BHADEX-NEXUS:"+code}]});set("nexusNfcStatus","Pairing code written. Tap the NFC tag with the receiving device, then confirm the code before pairing.");}
 catch(e){set("nexusNfcStatus","NFC write unavailable: "+(e.message||e.name)+". Check NFC is enabled and try again.");}
});
nfcRead?.addEventListener("click",async()=>{
 try{const reader=new NDEFReader();await reader.scan();set("nexusNfcStatus","Ready. Hold this device near the NFC tag.");reader.onreading=event=>{for(const record of event.message.records){if(record.recordType==="text"){const decoder=new TextDecoder(record.encoding||"utf-8");const value=decoder.decode(record.data);if(value.startsWith("BHADEX-NEXUS:")&&syncCode(value.slice(13)))return;}}set("nexusNfcStatus","Tag read, but it did not contain a NEXUS pairing code.");};reader.onreadingerror=()=>set("nexusNfcStatus","Could not read this NFC tag. Try again or use QR/manual pairing.");}
 catch(e){set("nexusNfcStatus","NFC read unavailable: "+(e.message||e.name)+". Check permissions and NFC settings.");}
});
wired?.addEventListener("click",()=>{
 const conn=navigator.connection||navigator.mozConnection||navigator.webkitConnection;
 const type=conn?.type||conn?.effectiveType||"not exposed by this browser";
 const online=navigator.onLine;
 const usbTether="Connect the phone by USB, enable USB tethering in phone settings, and confirm the PC has network access. Then use Offline Connection > QR/manual offer-answer on both devices.";
 set("nexusWiredStatus",(online?"Browser is online. ":"Browser reports offline. ")+"Network type hint: "+type+". "+usbTether+" The browser cannot reliably identify whether the route is USB, Ethernet or Wi-Fi.");
});
if(wired){set("nexusWiredStatus","Wired LAN works through the same local-network WebRTC path. Browser network-type details: "+((navigator.connection&&navigator.connection.type)||"not exposed")+". USB tethering instructions are shown when you check.");}
})();