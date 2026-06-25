import { useState, useRef, useEffect, useCallback } from "react";

// ── KaTeX loaded from CDN ──────────────────────────────────────────────────
const KATEX_CSS = "https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/katex.min.css";
const KATEX_JS  = "https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/katex.min.js";
const KATEX_AUTO= "https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/contrib/auto-render.min.js";

// ── config ──────────────────────────────────────────────────────────────────
const CFG = {
  snapIntervalMs:  4000,
  snapJpegQuality: 0.72,
  diffThreshold:   0.008,
  maxBufferSnaps:  16,
  autoCheckMs:     480000, // 8 min
};

// ── palette ───────────────────────────────────────────────────────────────────
const C = {
  board:"#192819", boardHi:"#1d2e1d",
  chalk:"#f0ece0", chalkDim:"#6a7a6a",
  accent:"#c8b560", accentDim:"#4a4428",
  myColor:"#7ecfdf", aiColor:"#e8c88a",
  panel:"#0d170d", panel2:"#111a11",
  border:"#223022", border2:"#2a3a2a",
  red:"#c03838", green:"#4a9a4a",
  tag:"#1e2e1e",
  slideAccent:"#5a8ab0",
  paperAccent:"#8a5ab0",
  notesAccent:"#4a9a4a",
};
const FONT = { mono:"'Courier New',monospace", ui:"system-ui,sans-serif" };

const MODES = {
  notes:  { label:"Notes",  color:C.notesAccent, icon:"📓", desc:"Running markdown notes" },
  slides: { label:"Slides", color:C.slideAccent,  icon:"📊", desc:"Beamer talk slides"    },
  paper:  { label:"Paper",  color:C.paperAccent,  icon:"📄", desc:"AMS article fragment"  },
};

// ── helpers ───────────────────────────────────────────────────────────────────
function getPos(e, cv) {
  const r = cv.getBoundingClientRect();
  const sx = cv.width/r.width, sy = cv.height/r.height;
  const s = e.touches ? e.touches[0] : e;
  return { x:(s.clientX-r.left)*sx, y:(s.clientY-r.top)*sy };
}
function fmt(ms) {
  const s=Math.floor(ms/1000), m=Math.floor(s/60);
  return `${String(m).padStart(2,"0")}:${String(s%60).padStart(2,"0")}`;
}
function snapJpeg(cv) { return cv.toDataURL("image/jpeg",CFG.snapJpegQuality).split(",")[1]; }
function pixelDiff(cv, prev) {
  if (!prev) return 1;
  const d = cv.getContext("2d").getImageData(0,0,cv.width,cv.height).data;
  let n=0;
  for (let i=0;i<d.length;i+=32)
    if (Math.abs(d[i]-prev[i])>12||Math.abs(d[i+1]-prev[i+1])>12||Math.abs(d[i+2]-prev[i+2])>12) n++;
  return n/(d.length/32);
}
function drawGrid(ctx,w,h) {
  ctx.fillStyle=C.board; ctx.fillRect(0,0,w,h);
  ctx.strokeStyle=C.boardHi; ctx.lineWidth=0.5;
  for(let x=0;x<w;x+=60){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke();}
  for(let y=0;y<h;y+=60){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
}

// ── KaTeX renderer ──────────────────────────────────────────────────────────
// Splits text on $...$ and $$...$$ and renders math inline
function MathText({ text }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current || !window.renderMathInElement) return;
    ref.current.innerHTML = escapeHtmlPreservingMath(text);
    try {
      window.renderMathInElement(ref.current, {
        delimiters: [
          { left:"$$", right:"$$", display:true },
          { left:"$",  right:"$",  display:false },
          { left:"\\[",right:"\\]",display:true  },
          { left:"\\(",right:"\\)",display:false },
        ],
        throwOnError: false,
      });
    } catch(_) {}
  }, [text]);
  return (
    <div ref={ref} style={{
      fontFamily:FONT.mono, fontSize:11.5, color:C.chalk,
      lineHeight:1.7, wordBreak:"break-word",
    }} />
  );
}

function escapeHtmlPreservingMath(text) {
  // Preserve math delimiters while escaping HTML in prose
  // Simple approach: replace < > & outside math spans
  return text
    .replace(/&/g,"&amp;")
    .replace(/</g,"&lt;")
    .replace(/>/g,"&gt;")
    // un-escape inside $...$ (KaTeX handles its own parsing)
    // This is a simplified pass — KaTeX auto-render is robust enough
}

// ── chat message ──────────────────────────────────────────────────────────────
function ChatMsg({ role, text }) {
  return (
    <div style={{ marginBottom:14, borderLeft:`3px solid ${role==="user"?C.myColor:C.aiColor}`, paddingLeft:9 }}>
      <div style={{ fontSize:9, letterSpacing:"0.1em", textTransform:"uppercase",
        color:role==="user"?C.myColor:C.aiColor, fontFamily:FONT.ui, marginBottom:4 }}>
        {role==="user"?"You":"Claude"}
      </div>
      {role==="assistant"
        ? <MathText text={text}/>
        : <div style={{fontFamily:FONT.mono,fontSize:11.5,color:C.chalk,
            lineHeight:1.65,whiteSpace:"pre-wrap",wordBreak:"break-word"}}>{text}</div>
      }
    </div>
  );
}

// ── mode pill ───────────────────────────────────────────────────────────────────
function ModePill({ id, current, onSelect }) {
  const m = MODES[id];
  const active = current===id;
  return (
    <button onClick={()=>onSelect(id)} title={m.desc} style={{
      padding:"3px 9px", fontSize:10, cursor:"pointer", borderRadius:12,
      background: active ? m.color : "transparent",
      color: active ? C.panel : C.chalkDim,
      border:`1px solid ${active ? m.color : C.border}`,
      transition:"all 0.15s", fontWeight: active?700:400,
    }}>{m.icon} {m.label}</button>
  );
}

// ── snap badge ──────────────────────────────────────────────────────────────────
function SnapBadge({ snap }) {
  return (
    <span title={snap.speech||"(no speech)"} style={{
      background:C.tag, border:`1px solid ${C.border2}`,
      borderRadius:3, padding:"1px 5px",
      fontSize:9, color:C.accent, fontFamily:FONT.mono, cursor:"default",
    }}>{fmt(snap.t)}{snap.speech?"🎤":""}</span>
  );
}

// ── system prompts per mode ───────────────────────────────────────────────────
function systemPrompt(mode) {
  const base = `You are a mathematical collaborator working at a shared blackboard with a mathematician specialising in operator algebras, von Neumann algebras, II₁ factors, C*-algebras, and noncommutative geometry. You receive batches of timestamped (image, speech) snapshot pairs. Use speech to resolve handwriting ambiguity. Respond briefly as a thoughtful colleague (2–4 sentences), then produce a fenced output block.`;
  const outputs = {
    notes: `After your brief response, output a fenced \`\`\`markdown block with concise notes capturing the new mathematical content: definitions, key steps, intuitions. Use $...$ for inline math and $$...$$ for display math. Append only new content.`,
    slides: `After your brief response, output a fenced \`\`\`latex block containing one or two Beamer frames capturing the key idea from this batch. Use \\begin{frame}{Title}...\\end{frame}. Each frame should have a clear title, 2–4 bullet points or a key equation. Append only new frames.`,
    paper: `After your brief response, output a fenced \`\`\`latex block in AMS article style capturing the mathematical content as a theorem/definition/proof fragment. Use \\begin{theorem}, \\begin{definition}, \\begin{proof} etc. as appropriate. Append only new content.`,
  };
  return base + "\n\n" + outputs[mode];
}

function buildContent(snaps, doc, mode) {
  const content = [];
  if (doc) {
    content.push({ type:"text", text:
      `Current accumulated ${MODES[mode].label.toLowerCase()}:\n\`\`\`\n${doc}\n\`\`\`\n\nContinuing with ${snaps.length} new snapshots:` });
  } else {
    content.push({ type:"text", text:`${snaps.length} timestamped snapshots from a live session:` });
  }
  for (let i=0;i<snaps.length;i++) {
    const s=snaps[i];
    content.push({ type:"text", text:`\n── Snap ${i+1}/${snaps.length} [t=${fmt(s.t)}] Speech: "${s.speech||"(none)"}"` });
    content.push({ type:"image", source:{ type:"base64", media_type:"image/jpeg", data:s.image }});
  }
  content.push({ type:"text", text:"Respond as collaborator, then produce the output block." });
  return content;
}

function extractBlock(reply, mode) {
  const fence = mode==="notes" ? "markdown" : "latex";
  const re = new RegExp("```" + fence + "([\\s\\S]*?)```");
  const m = reply.match(re);
  if (m) return m[1].trim();
  // fallback: any fenced block
  const fb = reply.match(/```[\w]*\n?([\s\S]*?)```/);
  if (fb) return fb[1].trim();
  return "";
}

// ── main component ────────────────────────────────────────────────────────────
export default function MathWhiteboard() {
  const canvasRef   = useRef(null);
  const chatEndRef  = useRef(null);
  const docEndRef   = useRef(null);
  const recognRef   = useRef(null);
  const snapTimer   = useRef(null);
  const autoTimer   = useRef(null);
  const activeRef   = useRef(false);
  const t0Ref       = useRef(null);
  const speechBuf   = useRef("");
  const prevPx      = useRef(null);
  const lastPt      = useRef(null);
  const historyRef  = useRef([]);
  const docRef      = useRef("");
  const modeRef     = useRef("slides");
  const bufferRef   = useRef([]);  // keep in sync with state for use in callbacks

  const [active,   setActive]   = useState(false);
  const [tool,     setTool]     = useState("pen");
  const [strokeW,  setStrokeW]  = useState(3);
  const [buffer,   setBuffer]   = useState([]);
  const [messages, setMessages] = useState([]);
  const [doc,      setDoc]      = useState("");
  const [mode,     setMode]     = useState("slides");
  const [liveText, setLive]     = useState("");
  const [loading,  setLoading]  = useState(false);
  const [status,   setStatus]   = useState("Press ▶ to begin");
  const [tab,      setTab]      = useState("chat");
  const [katexReady, setKatex]  = useState(false);
  const [speechOk, setSpeechOk] = useState(false);

  // keep refs in sync
  useEffect(() => { modeRef.current = mode; }, [mode]);
  useEffect(() => { bufferRef.current = buffer; }, [buffer]);
  useEffect(() => { docRef.current = doc; }, [doc]);

  // ── load KaTeX ──────────────────────────────────────────────────────────
  useEffect(() => {
    // CSS
    const link = document.createElement("link");
    link.rel="stylesheet"; link.href=KATEX_CSS;
    document.head.appendChild(link);
    // JS then auto-render
    const s1 = document.createElement("script"); s1.src=KATEX_JS;
    s1.onload = () => {
      const s2 = document.createElement("script"); s2.src=KATEX_AUTO;
      s2.onload = () => setKatex(true);
      document.head.appendChild(s2);
    };
    document.head.appendChild(s1);
  }, []);

  // ── init canvas ───────────────────────────────────────────────────────────
  useEffect(() => {
    const cv = canvasRef.current;
    cv.width=1400; cv.height=800;
    drawGrid(cv.getContext("2d"),cv.width,cv.height);
    if ("webkitSpeechRecognition" in window || "SpeechRecognition" in window)
      setSpeechOk(true);
  }, []);

  useEffect(() => { chatEndRef.current?.scrollIntoView({behavior:"smooth"}); }, [messages]);
  useEffect(() => { if(tab==="doc") docEndRef.current?.scrollIntoView({behavior:"smooth"}); }, [doc,tab]);

  // ── checkpoint ──────────────────────────────────────────────────────────────
  const checkpoint = useCallback(async (snaps) => {
    if (!snaps?.length || loading) return;
    setLoading(true);
    const m = modeRef.current;
    setStatus(`Checkpoint — Claude reading ${snaps.length} frames…`);

    const speechLine = snaps.filter(s=>s.speech).map(s=>`[${fmt(s.t)}] ${s.speech}`).join(" · ")||"(drawing only)";
    setMessages(prev=>[...prev,{role:"user",text:`📸 ${snaps.length} snapshots · ${speechLine}`}]);

    const content = buildContent(snaps, docRef.current, m);
    const userMsg = { role:"user", content };
    const history = [...historyRef.current, userMsg];

    try {
      const res = await fetch("/api/chat",{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body: JSON.stringify({
          model:"claude-sonnet-4-6",
          max_tokens:1000,
          system: systemPrompt(m),
          messages: history,
        }),
      });
      const data = await res.json();
      const reply = data.content?.map(b=>b.text||"").join("")||"";
      const block = extractBlock(reply, m);

      // update running doc
      if (block) {
        const newDoc = docRef.current ? docRef.current+"\n\n"+block : block;
        docRef.current = newDoc;
        setDoc(newDoc);
      }

      // trim history to save tokens: keep a compact summary
      historyRef.current = [
        ...historyRef.current,
        { role:"user", content:`[Checkpoint: ${snaps.length} frames, mode=${m}]` },
        { role:"assistant", content: reply },
      ].slice(-20); // keep last 20 turns max

      setMessages(prev=>[...prev,{role:"assistant",text:reply}]);
      setBuffer([]);
      bufferRef.current=[];
      prevPx.current=null;
      setStatus(`✓ ${fmt(Date.now()-t0Ref.current)} · ${MODES[m].icon} ${MODES[m].label} updated`);
    } catch(err) {
      setStatus("Error: "+err.message);
      setMessages(prev=>[...prev,{role:"assistant",text:"Error: "+err.message}]);
    } finally {
      setLoading(false);
    }
  },[loading]);

  // ── snapshot ──────────────────────────────────────────────────────────────
  const trySnap = useCallback(()=>{
    if (!activeRef.current) return;
    const cv = canvasRef.current;
    const diff = pixelDiff(cv, prevPx.current);
    const speech = speechBuf.current.trim();
    if (diff < CFG.diffThreshold && !speech) return;

    const snap = { t:Date.now()-t0Ref.current, image:snapJpeg(cv), speech };
    prevPx.current = cv.getContext("2d").getImageData(0,0,cv.width,cv.height).data.slice();
    speechBuf.current = "";

    const next = [...bufferRef.current, snap];
    bufferRef.current = next;
    setBuffer([...next]);

    if (next.length >= CFG.maxBufferSnaps) {
      checkpoint(next);
    }
  },[checkpoint]);

  // ── session control ───────────────────────────────────────────────────────
  const startSession = useCallback(()=>{
    t0Ref.current = Date.now();
    activeRef.current = true;
    speechBuf.current = "";
    prevPx.current = null;
    bufferRef.current = [];
    setBuffer([]);
    setActive(true);
    setStatus("Live — draw and speak");

    snapTimer.current = setInterval(trySnap, CFG.snapIntervalMs);
    autoTimer.current = setInterval(()=>{
      if (bufferRef.current.length) checkpoint(bufferRef.current);
    }, CFG.autoCheckMs);

    if (speechOk) startSpeech();
  },[trySnap, checkpoint, speechOk]);

  const pauseSession = useCallback(()=>{
    activeRef.current = false;
    setActive(false);
    clearInterval(snapTimer.current);
    clearInterval(autoTimer.current);
    recognRef.current?.stop();
    setLive("");
    trySnap(); // final snap
    setStatus("Paused");
  },[trySnap]);

  function startSpeech() {
    const SR = window.SpeechRecognition||window.webkitSpeechRecognition;
    const r = new SR();
    r.continuous=true; r.interimResults=true; r.lang="en-US";
    r.onresult=(ev)=>{
      let interim="",final="";
      for(let i=ev.resultIndex;i<ev.results.length;i++){
        if(ev.results[i].isFinal) final+=ev.results[i][0].transcript+" ";
        else interim+=ev.results[i][0].transcript;
      }
      if(final) speechBuf.current+=final;
      setLive(interim);
    };
    r.onend=()=>{ setLive(""); if(activeRef.current){try{r.start();}catch(_){}} };
    r.onerror=(e)=>{ if(e.error!=="aborted") setStatus("Mic: "+e.error); };
    r.start();
    recognRef.current=r;
  }

  // ── drawing ───────────────────────────────────────────────────────────────
  const startDraw = useCallback((e)=>{
    if(!activeRef.current) return;
    e.preventDefault();
    const pt=getPos(e,canvasRef.current); lastPt.current=pt;
    const ctx=canvasRef.current.getContext("2d");
    ctx.beginPath(); ctx.arc(pt.x,pt.y,strokeW/2,0,Math.PI*2);
    ctx.fillStyle=tool==="eraser"?C.board:C.myColor; ctx.fill();
  },[tool,strokeW]);

  const draw = useCallback((e)=>{
    if(!activeRef.current||!lastPt.current) return;
    e.preventDefault();
    const cv=canvasRef.current, ctx=cv.getContext("2d");
    const pt=getPos(e,cv);
    ctx.beginPath(); ctx.moveTo(lastPt.current.x,lastPt.current.y); ctx.lineTo(pt.x,pt.y);
    ctx.strokeStyle=tool==="eraser"?C.board:C.myColor;
    ctx.lineWidth=tool==="eraser"?strokeW*5:strokeW;
    ctx.lineCap="round"; ctx.lineJoin="round"; ctx.stroke();
    lastPt.current=pt;
  },[tool,strokeW]);

  const endDraw = useCallback(()=>{ lastPt.current=null; },[]);

  const clearBoard = ()=>{
    drawGrid(canvasRef.current.getContext("2d"),canvasRef.current.width,canvasRef.current.height);
    prevPx.current=null;
    setStatus("Board cleared");
  };

  // ── export ────────────────────────────────────────────────────────────────
  const downloadDoc = ()=>{
    const ext = mode==="notes"?"md":"tex";
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([doc],{type:"text/plain"}));
    a.download=`session.${ext}`; a.click();
  };

  const modeColor = MODES[mode].color;
  const bufLen = buffer.length;

  // ── render ────────────────────────────────────────────────────────────────
  return (
    <div style={{display:"flex",flexDirection:"column",height:"100vh",
      background:C.panel,color:C.chalk,fontFamily:FONT.ui,overflow:"hidden"}}>

      {/* ── top bar ── */}
      <div style={{display:"flex",alignItems:"center",gap:8,padding:"6px 12px",
        borderBottom:`1px solid ${C.border}`,flexShrink:0,background:C.panel2}}>

        <span style={{color:C.accent,fontSize:14,fontWeight:700,letterSpacing:"0.05em",whiteSpace:"nowrap"}}>
          ◆ MathBoard
        </span>
        <span style={{color:C.chalkDim,fontSize:9,marginRight:6}}>× Claude</span>

        {/* output mode */}
        <div style={{display:"flex",gap:4,alignItems:"center",borderLeft:`1px solid ${C.border}`,paddingLeft:8}}>
          {Object.keys(MODES).map(id=><ModePill key={id} id={id} current={mode} onSelect={m=>{setMode(m);modeRef.current=m;}}/>)}
        </div>

        <div style={{flex:1}}/>

        {/* tools */}
        <div style={{display:"flex",gap:4,alignItems:"center"}}>
          {["pen","eraser"].map(t=>(
            <button key={t} onClick={()=>setTool(t)} style={{
              padding:"2px 7px",fontSize:10,cursor:"pointer",borderRadius:3,
              background:tool===t?C.accent:"transparent",
              color:tool===t?C.panel:C.chalkDim,
              border:`1px solid ${tool===t?C.accent:C.border}`,
            }}>{t==="pen"?"✎":"⌫"}</button>
          ))}
          <select value={strokeW} onChange={e=>setStrokeW(+e.target.value)} style={{
            background:C.panel,color:C.chalk,border:`1px solid ${C.border}`,
            borderRadius:3,padding:"2px 4px",fontSize:10,
          }}>
            {[1,2,3,5,8,12].map(w=><option key={w} value={w}>{w}px</option>)}
          </select>
          <button onClick={clearBoard} style={{
            padding:"2px 7px",fontSize:10,cursor:"pointer",
            background:"transparent",color:C.red,border:`1px solid ${C.red}`,borderRadius:3,
          }}>✕</button>
        </div>

        <div style={{fontSize:10,color:C.chalkDim,fontStyle:"italic",whiteSpace:"nowrap",maxWidth:200,overflow:"hidden",textOverflow:"ellipsis"}}>
          {status}
        </div>
      </div>

      {/* ── main row ── */}
      <div style={{display:"flex",flex:1,overflow:"hidden"}}>

        {/* ── canvas ── */}
        <div style={{flex:1,position:"relative",overflow:"hidden"}}>
          <canvas ref={canvasRef}
            style={{width:"100%",height:"100%",display:"block",touchAction:"none",
              cursor:!active?"not-allowed":tool==="eraser"?"cell":"crosshair"}}
            onMouseDown={startDraw} onMouseMove={draw} onMouseUp={endDraw} onMouseLeave={endDraw}
            onTouchStart={startDraw} onTouchMove={draw} onTouchEnd={endDraw}
          />

          {/* start overlay */}
          {!active&&(
            <div style={{position:"absolute",inset:0,display:"flex",flexDirection:"column",
              alignItems:"center",justifyContent:"center",background:"rgba(6,12,6,0.65)",gap:16}}>
              <div style={{color:C.chalkDim,fontSize:12,textAlign:"center",lineHeight:2}}>
                Draw · Speak · Think<br/>
                <span style={{color:C.accent,fontSize:11}}>
                  Output mode: {MODES[mode].icon} {MODES[mode].label}
                </span>
              </div>
              <button onClick={startSession} style={{
                padding:"11px 30px",fontSize:14,fontWeight:700,
                background:modeColor,color:C.panel,
                border:"none",borderRadius:7,cursor:"pointer",letterSpacing:"0.05em",
              }}>▶ Start Session</button>
            </div>
          )}

          {/* live speech */}
          {liveText&&(
            <div style={{position:"absolute",bottom:10,left:10,right:"31%",
              background:"rgba(6,12,6,0.9)",border:`1px solid ${C.accent}`,
              borderRadius:5,padding:"4px 9px",
              fontSize:11,color:C.accent,fontStyle:"italic",fontFamily:FONT.mono}}>
              🎤 {liveText}
            </div>
          )}

          {/* recording badge */}
          {active&&(
            <div style={{position:"absolute",top:8,left:8,display:"flex",alignItems:"center",gap:5,
              background:"rgba(6,12,6,0.82)",border:`1px solid ${C.border}`,
              borderRadius:20,padding:"2px 9px",fontSize:10,color:C.chalk}}>
              <span style={{width:6,height:6,borderRadius:"50%",background:C.red,
                boxShadow:`0 0 5px ${C.red}`,display:"inline-block",animation:"pulse 1.2s infinite"}}/>
              {bufLen}/{CFG.maxBufferSnaps} · {MODES[mode].icon} {speechOk?"🎤":""}
            </div>
          )}

          {/* snap badges bottom-right */}
          {bufLen>0&&(
            <div style={{position:"absolute",bottom:10,right:8,
              display:"flex",flexWrap:"wrap",gap:3,justifyContent:"flex-end",maxWidth:180}}>
              {buffer.map((s,i)=><SnapBadge key={i} snap={s}/>)}
            </div>
          )}
        </div>

        {/* ── right panel ── */}
        <div style={{width:300,display:"flex",flexDirection:"column",
          borderLeft:`1px solid ${C.border}`,background:C.panel}}>

          {/* tabs */}
          <div style={{display:"flex",borderBottom:`1px solid ${C.border}`,flexShrink:0}}>
            {[["chat","💬 Chat"],["doc",`${MODES[mode].icon} ${MODES[mode].label}`]].map(([t,label])=>(
              <button key={t} onClick={()=>setTab(t)} style={{
                flex:1,padding:"6px 0",fontSize:10,cursor:"pointer",border:"none",
                background:tab===t?C.panel2:"transparent",
                color:tab===t?(t==="doc"?modeColor:C.myColor):C.chalkDim,
                borderBottom:tab===t?`2px solid ${t==="doc"?modeColor:C.myColor}`:"2px solid transparent",
                letterSpacing:"0.07em",textTransform:"uppercase",
              }}>{label}</button>
            ))}
          </div>

          {/* chat */}
          {tab==="chat"&&(
            <div style={{flex:1,overflowY:"auto",padding:10,
              scrollbarWidth:"thin",scrollbarColor:`${C.border} transparent`}}>
              {messages.length===0&&(
                <div style={{color:C.chalkDim,fontSize:11,fontStyle:"italic",
                  marginTop:24,textAlign:"center",lineHeight:2}}>
                  {katexReady?"✓ KaTeX ready":"Loading KaTeX…"}<br/>
                  Claude checks in every<br/>~{CFG.maxBufferSnaps} snapshots.
                </div>
              )}
              {messages.map((m,i)=><ChatMsg key={i} role={m.role} text={m.text}/>)}
              {loading&&<div style={{color:C.accent,fontSize:11,fontStyle:"italic"}}>Claude is reading…</div>}
              <div ref={chatEndRef}/>
            </div>
          )}

          {/* doc */}
          {tab==="doc"&&(
            <div style={{flex:1,overflowY:"auto",padding:10,
              scrollbarWidth:"thin",scrollbarColor:`${C.border} transparent`}}>
              {!doc?(
                <div style={{color:C.chalkDim,fontSize:11,fontStyle:"italic",
                  marginTop:24,textAlign:"center",lineHeight:1.9}}>
                  {MODES[mode].icon} {MODES[mode].desc}<br/>builds here as you work.
                </div>
              ):(
                mode==="notes"
                  ? <MathText text={doc}/>
                  : <pre style={{fontFamily:FONT.mono,fontSize:10.5,color:C.chalk,
                      whiteSpace:"pre-wrap",wordBreak:"break-word",margin:0,lineHeight:1.65}}>{doc}</pre>
              )}
              <div ref={docEndRef}/>
            </div>
          )}

          {/* session controls */}
          <div style={{borderTop:`1px solid ${C.border}`,padding:8,
            display:"flex",gap:6,flexShrink:0}}>
            {active?(
              <button onClick={pauseSession} style={{
                flex:1,padding:"7px 0",fontSize:11,cursor:"pointer",
                background:C.red,color:"#fff",border:"none",borderRadius:4,
              }}>⏸ Pause</button>
            ):(
              <button onClick={startSession} style={{
                flex:1,padding:"7px 0",fontSize:11,cursor:"pointer",
                background:C.panel2,color:C.chalk,
                border:`1px solid ${C.border}`,borderRadius:4,
              }}>▶ Resume</button>
            )}
            <button onClick={()=>checkpoint(buffer)} disabled={loading||!bufLen} style={{
              flex:2,padding:"7px 0",fontSize:12,fontWeight:600,
              cursor:(loading||!bufLen)?"not-allowed":"pointer",
              background:(loading||!bufLen)?C.accentDim:modeColor,
              color:C.panel,border:"none",borderRadius:4,transition:"all 0.2s",
            }}>{loading?"Reading…":`Send (${bufLen})`}</button>
          </div>

          {/* export row */}
          <div style={{borderTop:`1px solid ${C.border}`,padding:"5px 8px",
            display:"flex",gap:5,flexShrink:0}}>
            <button onClick={downloadDoc} disabled={!doc} style={{
              flex:1,padding:"4px 0",fontSize:10,
              cursor:doc?"pointer":"not-allowed",
              background:doc?C.accentDim:"transparent",color:C.chalk,
              border:`1px solid ${doc?C.accent:C.border}`,borderRadius:3,
            }}>⬇ {mode==="notes"?".md":".tex"}</button>
            <button onClick={()=>navigator.clipboard.writeText(doc)} disabled={!doc} style={{
              flex:1,padding:"4px 0",fontSize:10,
              cursor:doc?"pointer":"not-allowed",
              background:"transparent",color:C.chalk,
              border:`1px solid ${C.border}`,borderRadius:3,
            }}>Copy</button>
            <button onClick={()=>{
              historyRef.current=[];docRef.current="";
              setDoc("");setMessages([]);setBuffer([]);bufferRef.current=[];
              setStatus("Session reset");
            }} style={{
              flex:1,padding:"4px 0",fontSize:10,cursor:"pointer",
              background:"transparent",color:C.chalkDim,
              border:`1px solid ${C.border}`,borderRadius:3,
            }}>↺ Reset</button>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes pulse{0%,100%{opacity:1}50%{opacity:0.2}}
        .katex{font-size:1em!important}
        .katex-display{margin:0.4em 0!important}
      `}</style>
    </div>
  );
}
