import React, { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Upload, Plus, Wallet, TrendingUp, TrendingDown, ReceiptText, Languages, LogOut, Trash2, LoaderCircle, X, Eye, EyeOff } from "lucide-react";
import { createWorker } from "tesseract.js";
import { jsPDF } from "jspdf";

const API = "";
const dict = {
  en: { overview:"Overview", income:"Income", expenses:"Expenses", balance:"Balance", add:"Add transaction", scan:"Scan receipt", upload:"Upload file", recent:"Recent transactions", date:"Date", amount:"Amount", category:"Category", merchant:"Merchant", note:"Note", save:"Save transaction", cancel:"Cancel", expense:"Expense", login:"Sign in", register:"Create account", email:"Email", password:"Password", name:"Name", logout:"Sign out", noRows:"No transactions yet", working:"Reading receipt…", confirm:"Review OCR result", theme:"Theme", exportPdf:"Export PDF", themes:{purple:"Purple Glass",black:"Premium Black Gold",white:"Minimal White Green",warm:"Warm Cozy",tech:"Dark Tech"} },
  zh: { overview:"总览", income:"收入", expenses:"支出", balance:"余额", add:"新增记录", scan:"扫描收据", upload:"上传文件", recent:"最近交易", date:"日期", amount:"金额", category:"类别", merchant:"商家", note:"备注", save:"保存记录", cancel:"取消", expense:"支出", login:"登录", register:"创建账户", email:"电子邮件", password:"密码", name:"姓名", logout:"退出登录", noRows:"暂无交易记录", working:"正在识别收据…", confirm:"确认 OCR 结果", theme:"主题", exportPdf:"导出 PDF", themes:{purple:"紫色玻璃",black:"黑金高级",white:"白绿简约",warm:"奶油暖色",tech:"蓝紫科技"} }
};
const money = n => new Intl.NumberFormat("en-MY",{style:"currency",currency:"MYR"}).format((n||0)/100);
const today = () => new Date().toISOString().slice(0,10);

async function api(url, options={}) {
  const r = await fetch(API+url,{credentials:"include",...options,headers:{...(options.body instanceof FormData?{}:{"Content-Type":"application/json"}),...(options.headers||{})}});
  const data = await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(data.error||"Request failed");
  return data;
}

export default function App(){
  const [lang,setLang]=useState(localStorage.getItem("pl_lang")||"en");
  const [theme,setTheme]=useState("purple");
  const t=dict[lang];
  const [user,setUser]=useState(null);
  const [resetToken,setResetToken]=useState(
    () =>
      new URLSearchParams(window.location.hash.slice(1)).get("reset") ||
      new URLSearchParams(window.location.search).get("reset") ||
      ""
  );
  const [authMode,setAuthMode]=useState(
    () =>
      new URLSearchParams(window.location.hash.slice(1)).has("reset") ||
      new URLSearchParams(window.location.search).has("reset")
        ? "reset"
        : "login"
  );
  const [showPassword,setShowPassword]=useState(false);
  const [notice,setNotice]=useState("");
  const [auth,setAuth]=useState({email:"",password:"",displayName:""});
  const [rows,setRows]=useState([]), [modal,setModal]=useState(false), [busy,setBusy]=useState(false);
  const [form,setForm]=useState({kind:"expense",amount:"",currency:"MYR",category:"Food",merchant:"",note:"",date:today(),attachmentId:""});
  const [file,setFile]=useState(null), [ocrText,setOcrText]=useState(""), [error,setError]=useState("");
  const cameraRef=useRef(null), fileRef=useRef(null);

  async function refresh(){ const d=await api("/api/transactions"); setRows(d.transactions); }
  useEffect(()=>{ api("/api/auth/me").then(d=>{setUser(d.user);return refresh()}).catch(()=>{}); },[]);
  useEffect(() => {
    if (resetToken) {
      // Remove the reset token from the address bar immediately.
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  useEffect(()=>{localStorage.setItem("pl_lang",lang)},[lang]);
  useEffect(()=>{if(user){const saved=user.theme||localStorage.getItem(`pl_theme_${user.id}`)||"purple";setTheme(saved);document.documentElement.dataset.theme=saved;}},[user]);
  async function changeTheme(value){setTheme(value);document.documentElement.dataset.theme=value;if(user){localStorage.setItem(`pl_theme_${user.id}`,value);try{await api("/api/auth/theme",{method:"PUT",body:JSON.stringify({theme:value})});}catch(e){setError(e.message);}}}

  const totals=useMemo(()=>rows.reduce((a,r)=>{a[r.kind]+=r.amountCents;return a},{income:0,expense:0}),[rows]);
  async function authSubmit(e){
    e.preventDefault();
    setError("");
    setNotice("");

    try {
      if (authMode === "forgot") {
        const d = await api("/api/auth/forgot-password", {
          method: "POST",
          body: JSON.stringify({ email: auth.email })
        });
        setNotice(d.message || "If an account exists, a reset link has been sent.");
        return;
      }

      if (authMode === "reset") {
        const d = await api("/api/auth/reset-password", {
          method: "POST",
          body: JSON.stringify({
            token: resetToken,
            password: auth.password
          })
        });
        setNotice(d.message || "Password reset successfully.");
        setAuth(v => ({...v, password:""}));
        setResetToken("");
        window.history.replaceState({}, "", "/");
        setAuthMode("login");
        return;
      }

      const d = await api(`/api/auth/${authMode}`, {
        method: "POST",
        body: JSON.stringify(auth)
      });
      setUser(d.user);
      await refresh();
    } catch(e) {
      setError(e.message);
    }
  }
  async function signOut(){await api("/api/auth/logout",{method:"POST"});setUser(null);setRows([])}
  function openModal(){setForm({kind:"expense",amount:"",currency:"MYR",category:"Food",merchant:"",note:"",date:today(),attachmentId:""});setFile(null);setOcrText("");setModal(true)}
  async function handleFile(f){
    if(!f)return;
    setFile(f);setBusy(true);setError("");
    try{
      const worker=await createWorker("eng+chi_sim");
      let result;
      try { result=await worker.recognize(f); } finally { await worker.terminate(); }
      setOcrText(result.data.text);
      const text=result.data.text;
      const amounts=[...text.matchAll(/(?:RM|MYR)?\s?(\d{1,5}[,.]\d{2})/gi)].map(m=>Number(m[1].replace(",","."))).filter(n=>n>0);
      const dateMatch=text.match(new RegExp("(20[0-9]{2})[-/]([0-9]{1,2})[-/]([0-9]{1,2})"));
      const lines=text.split(/\n/).map(x=>x.trim()).filter(Boolean);
      setForm(v=>({...v,amount:amounts.length?String(Math.max(...amounts)):"",merchant:lines[0]?.slice(0,120)||v.merchant,date:dateMatch?`${dateMatch[1]}-${String(dateMatch[2]).padStart(2,"0")}-${String(dateMatch[3]).padStart(2,"0")}`:v.date}));
    }catch(e){setError("OCR could not read this file. You can still enter the details manually.");}
    finally{setBusy(false)}
  }
  async function save(){
    setBusy(true);setError("");
    try{
      let attachmentId="";
      if(file){const fd=new FormData();fd.append("file",file);const up=await api("/api/attachments",{method:"POST",body:fd});attachmentId=up.attachment.id;}
      await api("/api/transactions",{method:"POST",body:JSON.stringify({...form,amount:Number(form.amount),attachmentId})});
      setModal(false);await refresh();
    }catch(e){setError(e.message)}finally{setBusy(false)}
  }
  async function remove(id){if(!confirm("Delete this transaction?"))return;try{await api(`/api/transactions/${id}`,{method:"DELETE"});await refresh()}catch(e){setError(e.message)}}
  function exportReceipt(r){
    const doc=new jsPDF();
    doc.setFontSize(22);doc.text("Pocketly",20,24);
    doc.setFontSize(12);doc.text("Electronic Receipt",20,34);
    doc.line(20,40,190,40);
    const lines=[`Type: ${r.kind}`,`Merchant: ${r.merchant||"—"}`,`Category: ${r.category}`,`Date: ${r.date}`,`Amount: ${r.currency} ${(r.amountCents/100).toFixed(2)}`,`Note: ${r.note||"—"}`,`Receipt reference: ${r.id}`];
    lines.forEach((line,i)=>doc.text(line,20,54+i*10));
    doc.setFontSize(9);doc.text("Generated from user-confirmed transaction details. Original receipt is retained separately.",20,145,{maxWidth:170});
    doc.save(`Pocketly-Receipt-${r.date}.pdf`);
  }


  if(!user) return (
    <main className="auth-shell">
      <img className="brand-logo" src="/icon.svg" alt="Pocketly" />
      <h1>Pocket<span>ly</span></h1>
      <p className="muted">Your money. Your clarity. Your control.</p>

      <form className="auth-card" onSubmit={authSubmit}>
        <h2>
          {authMode === "login" ? t.login :
           authMode === "register" ? t.register :
           authMode === "forgot" ?
             (lang === "en" ? "Forgot Password" : "忘记密码") :
             (lang === "en" ? "Reset Password" : "重设密码")}
        </h2>

        {authMode === "register" && (
          <input
            placeholder={t.name}
            value={auth.displayName}
            onChange={e => setAuth({...auth, displayName:e.target.value})}
            required
          />
        )}

        {authMode !== "reset" && (
          <input
            type="email"
            placeholder={t.email}
            value={auth.email}
            onChange={e => setAuth({...auth, email:e.target.value})}
            required
          />
        )}

        {authMode !== "forgot" && (
          <div className="password-field">
            <input
              type={showPassword ? "text" : "password"}
              minLength={authMode === "login" ? undefined : 10}
              maxLength="128"
              placeholder={
                t.password +
                (authMode === "login" ? "" : " (10+ characters)")
              }
              value={auth.password}
              onChange={e => setAuth({...auth, password:e.target.value})}
              required
            />
            <button
              type="button"
              className="password-toggle"
              onClick={() => setShowPassword(v => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              title={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff size={19}/> : <Eye size={19}/>}
            </button>
          </div>
        )}

        {error && <p className="error">{error}</p>}
        {notice && <p className="success-message">{notice}</p>}

        <button className="primary full" type="submit">
          {authMode === "login" ? t.login :
           authMode === "register" ? t.register :
           authMode === "forgot" ?
             (lang === "en" ? "Send Reset Link" : "发送重置链接") :
             (lang === "en" ? "Reset Password" : "重设密码")}
        </button>

        {authMode === "login" && <>
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setAuthMode("forgot");
              setError("");
              setNotice("");
            }}
          >
            {lang === "en" ? "Forgot password?" : "忘记密码？"}
          </button>
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setAuthMode("register");
              setError("");
              setNotice("");
            }}
          >
            {lang === "en" ? "Create a new account" : "创建新账户"}
          </button>
        </>}

        {authMode === "register" && (
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setAuthMode("login");
              setError("");
            }}
          >
            {lang === "en" ? "Already have an account? Sign in" : "已有账户？登录"}
          </button>
        )}

        {(authMode === "forgot" || authMode === "reset") && (
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setAuthMode("login");
              setResetToken("");
              setError("");
              setNotice("");
              window.history.replaceState({}, "", "/");
            }}
          >
            {lang === "en" ? "Back to sign in" : "返回登录"}
          </button>
        )}
      </form>

      <button
        className="language"
        onClick={() => setLang(lang === "en" ? "zh" : "en")}
      >
        <Languages size={16}/>
        {lang === "en" ? "中文" : "English"}
      </button>
    </main>
  );


  return <main className="app-shell">
    <header className="topbar"><div className="brand"><img className="brand-logo dashboard-brand-logo" src="/icon.svg" alt="Pocketly" /><b>Pocket<span>ly</span></b></div><div className="top-actions"><select className="theme-select" aria-label={t.theme} value={theme} onChange={e=>changeTheme(e.target.value)}>{Object.entries(t.themes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select><button className="icon-btn" onClick={()=>setLang(lang==="en"?"zh":"en")} aria-label="Language"><Languages/></button><button className="icon-btn" onClick={signOut} aria-label="Sign out"><LogOut/></button></div></header>
    <section className="welcome"><div><p className="eyebrow">{t.overview}</p><h1>{lang==="en"?`Welcome back, ${user.displayName}`:`欢迎回来，${user.displayName}`}</h1><p className="muted">{new Date().toLocaleDateString(lang==="en"?"en-MY":"zh-CN",{weekday:"long",year:"numeric",month:"long",day:"numeric"})}</p></div></section>
    <section className="summary-grid">
      <article className="summary-card balance"><span>{t.balance}</span><strong>{money(totals.income-totals.expense)}</strong><small>MYR · Lifetime</small></article>
      <article className="summary-card"><span><TrendingUp size={16}/> {t.income}</span><strong>{money(totals.income)}</strong></article>
      <article className="summary-card"><span><TrendingDown size={16}/> {t.expenses}</span><strong>{money(totals.expense)}</strong></article>
    </section>
    <section className="action-grid">
      <button className="action-card gold" onClick={openModal}><Plus/><b>{t.add}</b><small>Manual entry</small></button>
      <button className="action-card" onClick={()=>{openModal();setTimeout(()=>cameraRef.current?.click(),100)}}><Camera/><b>{t.scan}</b><small>Camera capture</small></button>
      <button className="action-card" onClick={()=>{openModal();setTimeout(()=>fileRef.current?.click(),100)}}><Upload/><b>{t.upload}</b><small>Photo or PDF</small></button>
    </section>
    <section className="transactions"><div className="section-head"><div><p className="eyebrow">ACTIVITY</p><h2>{t.recent}</h2></div><span className="count">{rows.length} records</span></div>
      {!rows.length?<div className="empty"><ReceiptText size={32}/><p>{t.noRows}</p></div>:<div className="table-wrap">{rows.map(r=><div className="transaction-row" key={r.id}><div className={`tx-icon ${r.kind}`}>{r.kind==="income"?<TrendingUp/>:<TrendingDown/>}</div><div className="tx-info"><b>{r.merchant||r.category}</b><small>{r.category} · {r.date}</small></div><strong className={r.kind}>{r.kind==="income"?"+":"−"}{money(r.amountCents)}</strong><button className="delete-btn" onClick={()=>exportReceipt(r)} aria-label={t.exportPdf} title={t.exportPdf}><ReceiptText size={16}/></button><button className="delete-btn" onClick={()=>remove(r.id)} aria-label="Delete"><Trash2 size={16}/></button></div>)}</div>}
    </section>
    {modal&&<div className="modal-backdrop" onClick={()=>setModal(false)}><section className="modal" onClick={e=>e.stopPropagation()}><div className="modal-head"><h2>{t.add}</h2><button className="icon-btn" onClick={()=>setModal(false)}><X/></button></div>
      <div className="kind-switch"><button className={form.kind==="expense"?"selected":""} onClick={()=>setForm({...form,kind:"expense"})}>{t.expense}</button><button className={form.kind==="income"?"selected":""} onClick={()=>setForm({...form,kind:"income"})}>{t.income}</button></div>
      <label>{t.amount}<input type="number" min="0.01" step="0.01" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})} placeholder="0.00"/></label>
      <div className="form-grid"><label>{t.category}<select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>{["Food","Transport","Shopping","Bills","Health","Education","Entertainment","Salary","Other"].map(c=><option key={c}>{c}</option>)}</select></label><label>{t.date}<input type="date" value={form.date} onChange={e=>setForm({...form,date:e.target.value})}/></label></div>
      <label>{t.merchant}<input value={form.merchant} onChange={e=>setForm({...form,merchant:e.target.value})}/></label><label>{t.note}<input value={form.note} onChange={e=>setForm({...form,note:e.target.value})}/></label>
      <div className="upload-row"><button type="button" className="secondary" onClick={()=>cameraRef.current?.click()}><Camera size={17}/> Camera</button><button type="button" className="secondary" onClick={()=>fileRef.current?.click()}><Upload size={17}/> Gallery / Files</button></div>
      <input ref={cameraRef} hidden type="file" accept="image/*" capture="environment" onChange={e=>handleFile(e.target.files?.[0])}/>
      <input ref={fileRef} hidden type="file" accept="image/*,.pdf,.heic,application/pdf" onChange={e=>handleFile(e.target.files?.[0])}/>
      {file&&<p className="file-name">{file.name} · {(file.size/1024/1024).toFixed(2)} MB</p>}
      {busy&&<p className="muted"><LoaderCircle className="spin" size={16}/> {t.working}</p>}
      {ocrText&&<details><summary>{t.confirm}</summary><pre>{ocrText.slice(0,3000)}</pre></details>}
      {error&&<p className="error">{error}</p>}
      <div className="modal-actions"><button className="secondary" onClick={()=>setModal(false)}>{t.cancel}</button><button className="primary" disabled={busy||!form.amount} onClick={save}>{t.save}</button></div>
    </section></div>}
    <footer>POCKETLEDGER <span>·</span> PRIVATE BY DESIGN</footer>
  </main>;
}
