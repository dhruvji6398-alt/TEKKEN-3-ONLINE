const $ = (id) => document.getElementById(id);
const screens = ["home","roomPanel","gamePanel"];
let socket=null,role=null,guestConnected=false,gameObjectUrl=null,biosObjectUrl=null;
function show(id){screens.forEach(s=>$(s).classList.toggle("hidden",s!==id));}
function randomRoom(){return Math.random().toString(36).slice(2,8).toUpperCase();}
function roomUrl(id){const u=new URL(location.href);u.searchParams.set("room",id);return u.toString();}
function setError(msg){$("roomError").textContent=msg||"";}
function setGuest(connected){guestConnected=connected;$("guestStatus").textContent=connected?"Friend connected":"Waiting for your friend…";$("launchRoomBtn").disabled=!connected;}
function wsUrl(){const raw=window.TEKKEN_CONFIG?.ROOM_SERVER_URL||"";return raw.replace(/^https:/,"wss:").replace(/^http:/,"ws:");}
function connectRoom(id,playerRole){
 const endpoint=wsUrl();if(!endpoint){setError("Room server is not configured yet. Deploy the Worker and set ROOM_SERVER_URL in config.js.");return;}
 if(socket)socket.close();role=playerRole;
 socket=new WebSocket(endpoint.replace(/\/$/,"")+"/room/"+id+"?role="+playerRole);
 socket.onopen=()=>{setError("");$("roomCode").textContent=id;$("inviteUrl").value=roomUrl(id);$("roomInfo").classList.remove("hidden");$("roomActions").classList.add("hidden");$("roomTitle").textContent=playerRole==="host"?"Private room created":"You joined the room";$("roomDescription").textContent=playerRole==="host"?"Send this link to your friend. You are Player 1.":"You are Player 2. Wait for the host to load the game.";if(playerRole==="guest")setGuest(true);};
 socket.onmessage=ev=>{let msg;try{msg=JSON.parse(ev.data)}catch{return;}if(msg.type==="peer-joined"&&role==="host")setGuest(true);if(msg.type==="peer-left"&&role==="host")setGuest(false);if(msg.type==="room-full")setError("This room already has two players.");if(msg.type==="signal"&&msg.payload)window.dispatchEvent(new CustomEvent("tekken-signal",{detail:msg.payload}));if(msg.type==="input"&&role==="host")window.dispatchEvent(new CustomEvent("tekken-remote-input",{detail:msg.payload}));};
 socket.onclose=()=>{if(role==="host")setGuest(false);};socket.onerror=()=>setError("Could not connect to the room server. Check the Worker URL and try again.");
}
function sendRoom(message){if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify(message));}
$("soloBtn").onclick=()=>{$("gameModeTitle").textContent="Play Tekken 3 · CPU";show("gamePanel");};
$("friendBtn").onclick=()=>{setError("");$("roomActions").classList.remove("hidden");$("roomInfo").classList.add("hidden");$("roomTitle").textContent="Create your room";show("roomPanel");};
$("createRoomBtn").onclick=()=>connectRoom(randomRoom(),"host");
$("joinRoomBtn").onclick=()=>{const id=$("roomCodeInput").value.trim().toUpperCase();if(!/^[A-Z0-9]{6}$/.test(id)){setError("Enter a valid 6-character room code.");return;}connectRoom(id,"guest");};
$("copyInviteBtn").onclick=async()=>{try{await navigator.clipboard.writeText($("inviteUrl").value);$("copyInviteBtn").textContent="COPIED";}catch{$("inviteUrl").select();document.execCommand("copy");}};
$("launchRoomBtn").onclick=()=>{if(role!=="host"||!guestConnected)return;$("gameModeTitle").textContent="Private Match · You are Player 1";show("gamePanel");};
$("exitGameBtn").onclick=()=>{if(socket)socket.close();show(role?"roomPanel":"home");};
document.querySelectorAll("[data-back]").forEach(b=>b.onclick=()=>{if(socket)socket.close();show("home");});
$("gameFile").onchange=()=>$("gameFileName").textContent=$("gameFile").files[0]?.name||"Choose your legally obtained game file";
$("biosFile").onchange=()=>$("biosFileName").textContent=$("biosFile").files[0]?.name||"Choose your own BIOS file";
function loadEmulator(){
 const game=$("gameFile").files[0],bios=$("biosFile").files[0];if(!game){$("gameStatus").textContent="Choose a game image first.";return;}
 if(gameObjectUrl)URL.revokeObjectURL(gameObjectUrl);if(biosObjectUrl)URL.revokeObjectURL(biosObjectUrl);
 gameObjectUrl=URL.createObjectURL(game);biosObjectUrl=bios?URL.createObjectURL(bios):"";
 const frame=document.createElement("iframe");frame.allow="autoplay; fullscreen; gamepad";frame.title="PlayStation emulator";
 const src='<!doctype html><html><head><meta charset="utf-8"><style>html,body,#game{margin:0;width:100%;height:100%;background:#000;overflow:hidden}</style></head><body><div id="game"></div><script>window.EJS_player="#game";window.EJS_core="psx";window.EJS_gameUrl='+JSON.stringify(gameObjectUrl)+';window.EJS_biosUrl='+JSON.stringify(biosObjectUrl)+';window.EJS_pathtodata="https://cdn.emulatorjs.org/stable/data/";window.EJS_startOnLoaded=true;<\/script><script src="https://cdn.emulatorjs.org/stable/data/loader.js"><\/script></body></html>';
 frame.srcdoc=src;$("game").replaceChildren(frame);$("emulatorPlaceholder").classList.add("hidden");$("gameStatus").textContent="Starting emulator…";
 frame.onload=()=>{$("gameStatus").textContent="Emulator frame loaded. Follow any on-screen setup prompts.";};
}
$("loadGameBtn").onclick=loadEmulator;
const defaults={p1:[["Up","ArrowUp"],["Down","ArrowDown"],["Left","ArrowLeft"],["Right","ArrowRight"],["Punch 1","A"],["Punch 2","S"],["Kick 1","Z"],["Kick 2","X"]],p2:[["Up","I"],["Down","K"],["Left","J"],["Right","L"],["Punch 1","F"],["Punch 2","G"],["Kick 1","V"],["Kick 2","B"]]};
function renderControls(){const saved=JSON.parse(localStorage.getItem("tekken-controls")||"null")||defaults;for(const who of ["p1","p2"]){$(who+"Controls").innerHTML="";saved[who].forEach(([label,key],i)=>{const row=document.createElement("label");row.className="control-item";row.innerHTML='<span>'+label+'</span><input aria-label="'+who+' '+label+'" data-player="'+who+'" data-index="'+i+'" value="'+key.replace(/&/g,"&amp;").replace(/"/g,"&quot;")+'">';$(who+"Controls").append(row);});}}
$("saveControlsBtn").onclick=()=>{const data={p1:[],p2:[]};document.querySelectorAll(".control-item input").forEach(i=>{data[i.dataset.player][Number(i.dataset.index)]=[defaults[i.dataset.player][Number(i.dataset.index)][0],i.value.trim()||defaults[i.dataset.player][Number(i.dataset.index)][1]];});localStorage.setItem("tekken-controls",JSON.stringify(data));$("saveControlsBtn").textContent="SAVED LOCALLY";setTimeout(()=>$("saveControlsBtn").textContent="SAVE CONTROL PREFERENCES",1500);};
renderControls();
const invited=new URLSearchParams(location.search).get("room");if(invited){$("roomCodeInput").value=invited.toUpperCase();show("roomPanel");$("roomTitle").textContent="Join your friend's room";$("roomDescription").textContent="You will join as Player 2.";connectRoom(invited.toUpperCase(),"guest");}
window.tekkenSendSignal=payload=>sendRoom({type:"signal",payload});window.tekkenSendP2Input=payload=>sendRoom({type:"input",payload});
