const $ = id => document.getElementById(id);
const screens = ["home","roomPanel","gamePanel"];
let socket = null, role = null, guestConnected = false, matchStarted = false;
let peer = null, localStream = null, pendingCandidates = [], offerStarted = false;

function show(id){ screens.forEach(s => $(s).classList.toggle("hidden", s !== id)); }
function randomRoom(){ return Math.random().toString(36).slice(2,8).toUpperCase(); }
function roomUrl(id){ const u = new URL(location.href); u.searchParams.set("room",id); return u.toString(); }
function setError(msg){ $("roomError").textContent = msg || ""; }
function setGuest(connected){
  guestConnected = connected;
  $("guestStatus").textContent = connected ? "Friend connected" : "Waiting for your friend…";
  $("launchRoomBtn").disabled = !connected;
  $("launchRoomBtn").textContent = connected ? "START MATCH" : "WAITING FOR PLAYER 2";
}
function wsUrl(){
  const raw = window.TEKKEN_CONFIG?.ROOM_SERVER_URL || "";
  return raw.replace(/^https:/,"wss:").replace(/^http:/,"ws:");
}
function sendRoom(message){
  if(socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}
function sendSignal(payload){ sendRoom({type:"signal",payload}); }

function connectRoom(id, playerRole){
  const endpoint = wsUrl();
  if(!endpoint){ setError("Room server is not configured."); return; }
  if(socket) socket.close();
  role = playerRole; matchStarted = false; offerStarted = false;
  socket = new WebSocket(endpoint.replace(/\/$/,"") + "/room/" + id + "?role=" + playerRole);
  socket.onopen = () => {
    setError("");
    $("roomCode").textContent = id;
    $("inviteUrl").value = roomUrl(id);
    $("roomInfo").classList.remove("hidden");
    $("roomActions").classList.add("hidden");
    $("roomTitle").textContent = playerRole === "host" ? "Private room created" : "Joined private room";
    $("roomDescription").textContent = playerRole === "host" ? "Share this invite link. You are Player 1." : "You are Player 2. Waiting for Player 1 to start.";
    $("hostStatus").textContent = playerRole === "host" ? "You are connected" : "Waiting for host…";
    $("guestStatus").textContent = "Waiting for your friend…";
    $("launchRoomBtn").disabled = true;
    $("launchRoomBtn").textContent = "WAITING FOR PLAYER 2";
  };
  socket.onmessage = async ev => {
    let msg; try { msg = JSON.parse(ev.data); } catch { return; }
    if(msg.type === "room-full"){ setError("This room already has two players."); return; }
    if(msg.type === "peer-joined"){
      if(role === "host") setGuest(true);
      else $("hostStatus").textContent = "Host connected";
    }
    if(msg.type === "peer-left"){
      if(role === "host") setGuest(false);
      else $("hostStatus").textContent = "Host disconnected";
      closePeer();
    }
    if(msg.type === "signal" && msg.payload) await handleSignal(msg.payload);
    if(msg.type === "input" && role === "host") dispatchRemoteInput(msg.payload);
  };
  socket.onclose = () => { if(role === "host") setGuest(false); };
  socket.onerror = () => setError("Could not connect to the room server.");
}

$("soloBtn").onclick = () => {
  $("gameModeTitle").textContent = "Play Tekken 3 · CPU";
  show("gamePanel");
  loadEmulator();
};
$("friendBtn").onclick = () => {
  setError(""); $("roomActions").classList.remove("hidden"); $("roomInfo").classList.add("hidden");
  $("roomTitle").textContent = "Create your room"; $("roomDescription").textContent = "You will be Player 1. Share the invite link.";
  show("roomPanel");
};
$("createRoomBtn").onclick = () => connectRoom(randomRoom(),"host");
$("joinRoomBtn").onclick = () => {
  const id = $("roomCodeInput").value.trim().toUpperCase();
  if(!/^[A-Z0-9]{6}$/.test(id)){ setError("Enter a valid 6-character room code."); return; }
  connectRoom(id,"guest");
};
$("copyInviteBtn").onclick = async () => {
  try { await navigator.clipboard.writeText($("inviteUrl").value); $("copyInviteBtn").textContent = "COPIED"; }
  catch { $("inviteUrl").select(); document.execCommand("copy"); }
};
$("launchRoomBtn").onclick = () => {
  if(role !== "host" || !guestConnected) return;
  matchStarted = true;
  sendSignal({kind:"start-match"});
  $("gameModeTitle").textContent = "Private Match · Player 1";
  show("gamePanel");
  loadEmulator();
};
$("exitGameBtn").onclick = () => {
  cleanupEmulator();
  closePeer(); if(socket) socket.close(); matchStarted = false; show(role ? "roomPanel" : "home");
};
document.querySelectorAll("[data-back]").forEach(b => b.onclick = () => { if(socket) socket.close(); closePeer(); show("home"); });

let selectedGameFiles = [];
let selectedBiosFile = null;
let activeGameUrl = null;

$("gameFilesInput").addEventListener("change", e => {
  selectedGameFiles = [...e.target.files];
  const names = selectedGameFiles.map(f=>f.name);
  $("gameAssetName").textContent = names.length ? names.join(", ") : "No game files selected";
  $("gameStatus").textContent = names.length ? "Game files selected. Press LOAD TEKKEN 3." : "Select the .cue and all track .bin files.";
});
$("biosFileInput").addEventListener("change", e => {
  selectedBiosFile = e.target.files[0] || null;
  $("biosAssetName").textContent = selectedBiosFile ? selectedBiosFile.name : "No BIOS selected — emulator may use HLE";
});

async function loadEmulator(){
  if(!selectedGameFiles.length){
    $("gameStatus").textContent = "Select a .chd or .zip file, or select the .cue and every referenced .bin track.";
    return;
  }

  const chdOrZip = selectedGameFiles.find(f => /\.(chd|zip)$/i.test(f.name));
  const cue = selectedGameFiles.find(f => /\.cue$/i.test(f.name));
  const bins = selectedGameFiles.filter(f => /\.bin$/i.test(f.name));

  if(chdOrZip && selectedGameFiles.length !== 1){
    $("gameStatus").textContent = "For CHD/ZIP, select only that one game file. Remove the extra selections and retry.";
    return;
  }
  if(!chdOrZip && (!cue || !bins.length)){
    $("gameStatus").textContent = "CUE/BIN set incomplete. Select the .cue and every .bin track together.";
    return;
  }
  if(cue){
    const cueText = await cue.text();
    const referenced = [...cueText.matchAll(/FILE\s+"([^"]+)"/gi)].map(m => m[1].toLowerCase());
    const selected = new Set(selectedGameFiles.map(f => f.name.toLowerCase()));
    const missing = referenced.filter(name => !selected.has(name));
    if(missing.length){
      $("gameStatus").textContent = "Missing track(s) referenced by CUE: " + missing.join(", ");
      return;
    }
  }

  $("loadGameBtn").disabled = true;
  $("emulatorPlaceholder").classList.remove("hidden");
  $("emulatorPlaceholder").innerHTML = "<span>PREPARING GAME</span><small>Preparing your local game files…</small>";

  try {
    let gameFile = chdOrZip;
    if(cue){
      if(typeof JSZip === "undefined") throw new Error("JSZip could not load. Check your connection and refresh.");
      const zip = new JSZip();
      for(const file of selectedGameFiles) zip.file(file.name, file);
      $("gameStatus").textContent = "Packaging CUE/BIN files. Large disc images need substantial free memory…";
      const blob = await zip.generateAsync({type:"blob", compression:"STORE"}, meta => {
        $("gameStatus").textContent = "Packaging game… " + Math.round(meta.percent) + "%";
      });
      gameFile = new File([blob], "tekken3-local.zip", {type:"application/zip"});
    }

    cleanupEmulator();
    activeGameUrl = URL.createObjectURL(gameFile);
    activeBiosUrl = selectedBiosFile ? URL.createObjectURL(selectedBiosFile) : null;

    $("gameStatus").textContent = "Starting PlayStation emulator…";
    $("emulatorPlaceholder").innerHTML = "<span>LOADING EMULATOR</span><small>Wait for the emulator to finish initializing…</small>";

    const frame = document.createElement("iframe");
    frame.allow = "autoplay; fullscreen; gamepad";
    frame.title = "PlayStation emulator";
    frame.setAttribute("allowfullscreen", "");
    $("game").replaceChildren(frame);
    $("remoteVideo").classList.add("hidden");

    const gameUrl = JSON.stringify(activeGameUrl);
    const biosUrl = JSON.stringify(activeBiosUrl || "");
    frame.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body,#game{margin:0;width:100%;height:100%;background:#000;overflow:hidden}</style></head><body><div id="game"></div><script>' +
      'window.EJS_player="#game";' +
      'window.EJS_core="psx";' +
      'window.EJS_gameUrl=' + gameUrl + ';' +
      'window.EJS_biosUrl=' + biosUrl + ';' +
      'window.EJS_pathtodata="https://cdn.emulatorjs.org/stable/data/";' +
      'window.EJS_startOnLoaded=true;' +
      'window.EJS_gameName="Tekken 3";' +
      'window.EJS_ready=function(){parent.postMessage({type:"tekken-emulator-ready",stage:"ready"},"*")};' +
      'window.EJS_onGameStart=function(){parent.postMessage({type:"tekken-emulator-ready",stage:"started"},"*")};' +
      '<\/script><script src="https://cdn.emulatorjs.org/stable/data/loader.js"><\/script></body></html>';

    frame.addEventListener("load", () => {
      $("gameStatus").textContent = "Emulator page loaded. Waiting for the game to initialize…";
    }, {once:true});
    window.addEventListener("message", onEmulatorMessage);
  } catch(err) {
    cleanupEmulator();
    $("gameStatus").textContent = "Could not start game: " + (err?.message || String(err));
    $("emulatorPlaceholder").innerHTML = "<span>GAME NOT STARTED</span><small>Check the selected files and try again.</small>";
  } finally {
    $("loadGameBtn").disabled = false;
  }
}

let activeBiosUrl = null;
function onEmulatorMessage(event){
  if(event.source !== $("game").querySelector("iframe")?.contentWindow) return;
  if(event.data?.type !== "tekken-emulator-ready") return;
  if(event.data.stage === "ready"){
    $("gameStatus").textContent = "Emulator ready. Start the game from the emulator screen.";
    return;
  }
  $("gameStatus").textContent = "Game started in the emulator.";
  $("emulatorPlaceholder").classList.add("hidden");
  const frame = $("game").querySelector("iframe");
  if(role === "host" && matchStarted) waitForCanvasAndStream(frame, 0);
}
function cleanupEmulator(){
  window.removeEventListener("message", onEmulatorMessage);
  $("game")?.replaceChildren();
  if(activeGameUrl){ URL.revokeObjectURL(activeGameUrl); activeGameUrl = null; }
  if(activeBiosUrl){ URL.revokeObjectURL(activeBiosUrl); activeBiosUrl = null; }
}
$("loadGameBtn").addEventListener("click", loadEmulator);
function waitForCanvasAndStream(frame, attempts){
  if(role !== "host" || !guestConnected || !matchStarted || offerStarted) return;
  let canvas = null;
  try { canvas = frame.contentDocument?.querySelector("canvas"); } catch {}
  if(canvas && canvas.captureStream){
    try {
      localStream = canvas.captureStream(30);
      const pc = createPeer();
      localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
      offerStarted = true;
      pc.createOffer().then(offer => pc.setLocalDescription(offer)).then(() => {
        sendSignal({kind:"offer",sdp:pc.localDescription});
        $("gameStatus").textContent = "Game running · streaming to Player 2";
      }).catch(err => $("gameStatus").textContent = "Stream setup failed: " + err.message);
      return;
    } catch(err){ $("gameStatus").textContent = "Canvas streaming unavailable: " + err.message; }
  }
  if(attempts < 80) setTimeout(() => waitForCanvasAndStream(frame, attempts + 1), 500);
  else $("gameStatus").textContent = "Game loaded, but this browser did not expose a streamable canvas.";
}
function createPeer(){
  if(peer) return peer;
  peer = new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"}]});
  peer.onicecandidate = e => { if(e.candidate) sendSignal({kind:"candidate",candidate:e.candidate}); };
  peer.ontrack = e => {
    const video = $("remoteVideo");
    video.srcObject = e.streams[0];
    video.classList.remove("hidden");
    $("emulatorPlaceholder").classList.add("hidden");
    video.play().catch(()=>{});
    $("gameStatus").textContent = "Connected to Player 1's game stream.";
  };
  peer.onconnectionstatechange = () => {
    if(peer && ["failed","disconnected","closed"].includes(peer.connectionState))
      $("gameStatus").textContent = "Player 2 stream disconnected.";
  };
  return peer;
}
async function handleSignal(payload){
  if(payload.kind === "start-match" && role === "guest"){
    matchStarted = true;
    $("gameModeTitle").textContent = "Private Match · Player 2";
    show("gamePanel");
    $("gameAssetName").textContent = "Watching Player 1";
    $("biosAssetName").textContent = "No local game files needed";
    $("emulatorPlaceholder").innerHTML = "<span>CONNECTING TO PLAYER 1</span><small>Waiting for the host's game stream…</small>";
    $("emulatorPlaceholder").classList.remove("hidden");
    return;
  }
  if(payload.kind === "offer" && role === "guest"){
    const pc = createPeer();
    await pc.setRemoteDescription(payload.sdp);
    for(const c of pendingCandidates) await pc.addIceCandidate(c);
    pendingCandidates = [];
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    sendSignal({kind:"answer",sdp:pc.localDescription});
  } else if(payload.kind === "answer" && role === "host" && peer){
    await peer.setRemoteDescription(payload.sdp);
    for(const c of pendingCandidates) await peer.addIceCandidate(c);
    pendingCandidates = [];
  } else if(payload.kind === "candidate" && payload.candidate){
    const pc = createPeer();
    if(pc.remoteDescription) await pc.addIceCandidate(payload.candidate);
    else pendingCandidates.push(payload.candidate);
  }
}
function closePeer(){
  if(peer){ peer.close(); peer = null; }
  if(localStream){ localStream.getTracks().forEach(t=>t.stop()); localStream = null; }
  pendingCandidates = []; offerStarted = false;
  $("remoteVideo").srcObject = null;
  $("remoteVideo").classList.add("hidden");
}
function controlKeys(player){
  return [...document.querySelectorAll('[data-player="'+player+'"]')].map(el=>el.value.trim()).filter(Boolean);
}
function dispatchRemoteInput(payload){
  if(!payload || typeof payload.key !== "string") return;
  const frame = $("game").querySelector("iframe");
  const win = frame?.contentWindow;
  const doc = frame?.contentDocument;
  if(!win || !doc) return;
  const key = payload.key;
  const code = key.length === 1 ? "Key" + key.toUpperCase() : key;
  const keyCode = key.length === 1 ? key.toUpperCase().charCodeAt(0) : ({ArrowUp:38,ArrowDown:40,ArrowLeft:37,ArrowRight:39,Enter:13,Shift:16,Control:17,Alt:18,Space:32}[key] || 0);
  const type = payload.down ? "keydown" : "keyup";
  const init = {key,code,keyCode,which:keyCode,bubbles:true,cancelable:true,repeat:false};
  win.dispatchEvent(new KeyboardEvent(type,init));
  doc.dispatchEvent(new KeyboardEvent(type,init));
}
document.addEventListener("keydown", e => {
  if(role !== "guest" || !matchStarted || e.repeat) return;
  const keys = controlKeys("p2");
  const found = keys.find(k => k.toLowerCase() === e.key.toLowerCase());
  if(found){ e.preventDefault(); sendRoom({type:"input",payload:{key:found,down:true}}); }
});
document.addEventListener("keyup", e => {
  if(role !== "guest" || !matchStarted) return;
  const keys = controlKeys("p2");
  const found = keys.find(k => k.toLowerCase() === e.key.toLowerCase());
  if(found){ e.preventDefault(); sendRoom({type:"input",payload:{key:found,down:false}}); }
});

const defaults = {
  p1:[["Up","ArrowUp"],["Down","ArrowDown"],["Left","ArrowLeft"],["Right","ArrowRight"],["Punch 1","A"],["Punch 2","S"],["Kick 1","Z"],["Kick 2","X"]],
  p2:[["Up","I"],["Down","K"],["Left","J"],["Right","L"],["Punch 1","F"],["Punch 2","G"],["Kick 1","V"],["Kick 2","B"]]
};
function renderControls(){
  let saved; try { saved = JSON.parse(localStorage.getItem("tekken-controls") || "null"); } catch {}
  saved = saved || defaults;
  for(const who of ["p1","p2"]){
    $(who+"Controls").innerHTML = "";
    saved[who].forEach(([label,key],i)=>{
      const row=document.createElement("label"); row.className="control-item";
      const span=document.createElement("span"); span.textContent=label;
      const input=document.createElement("input"); input.setAttribute("aria-label",who+" "+label);
      input.dataset.player=who; input.dataset.index=String(i); input.value=key;
      row.append(span,input); $(who+"Controls").append(row);
    });
  }
}
$("saveControlsBtn").onclick = () => {
  const data={p1:[],p2:[]};
  document.querySelectorAll(".control-item input").forEach(i=>{
    const player=i.dataset.player,index=Number(i.dataset.index);
    data[player][index]=[defaults[player][index][0],i.value.trim()||defaults[player][index][1]];
  });
  localStorage.setItem("tekken-controls",JSON.stringify(data));
  $("saveControlsBtn").textContent="SAVED LOCALLY";
  setTimeout(()=>$("saveControlsBtn").textContent="SAVE CONTROL PREFERENCES",1500);
};
renderControls();

const invited = new URLSearchParams(location.search).get("room");
if(invited){
  $("roomCodeInput").value = invited.toUpperCase();
  show("roomPanel");
  $("roomTitle").textContent = "Join your friend's room";
  $("roomDescription").textContent = "You will join as Player 2.";
  connectRoom(invited.toUpperCase(),"guest");
}
window.tekkenSendSignal = sendSignal;
window.tekkenSendP2Input = payload => sendRoom({type:"input",payload});