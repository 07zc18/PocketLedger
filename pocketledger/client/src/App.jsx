import React, { useEffect, useMemo, useRef, useState } from "react";
import { House, List, ChartNoAxesCombined, Settings, Camera, Upload, Plus, Wallet, TrendingUp, TrendingDown, ReceiptText, LogOut, UserRound, Trash2, LoaderCircle, X, Eye, EyeOff } from "lucide-react";

const API = "";
const t = {
  overview:"Overview", income:"Income", expenses:"Expenses",
  balance:"Balance", add:"Add transaction", scan:"Scan receipt",
  upload:"Upload file", recent:"Recent transactions", date:"Date",
  amount:"Amount", category:"Category", merchant:"Merchant",
  note:"Note", save:"Save transaction", cancel:"Cancel",
  expense:"Expense", login:"Sign in", register:"Create account",
  email:"Email", password:"Password", name:"Name", logout:"Sign out",
  noRows:"No transactions yet", working:"Saving transaction...",
  confirm:"Confirm", theme:"Theme", themes:"Themes",
  purple:"Purple", black:"Black", white:"White", warm:"Warm", tech:"Tech"
};
const money = n => new Intl.NumberFormat("en-MY",{style:"currency",currency:"MYR"}).format((n||0)/100);
const currencyMoney = (amount, currency="MYR") => new Intl.NumberFormat("en-MY",{style:"currency",currency}).format(Number(amount)||0);
const supportedCurrencies = ["MYR","USD","SGD","GBP","EUR","AUD","JPY","CNY","THB","IDR"];
const expenseCategories = [
  "Food & Dining", "Transportation", "Shopping", "Bills & Utilities",
  "Housing", "Healthcare", "Education", "Entertainment", "Travel",
  "Personal Care", "Gifts & Donations", "Fees & Charges", "Other Expenses"
];
const incomeCategories = [
  "Salary", "Freelance", "Business", "Investment", "Interest",
  "Rental Income", "Bonus", "Refund", "Gifts Received", "Other Income"
];
const today = () => new Date().toISOString().slice(0,10);

async function api(url, options={}) {
  const r = await fetch(API+url,{credentials:"include",...options,headers:{...(options.body instanceof FormData?{}:{"Content-Type":"application/json"}),...(options.headers||{})}});
  const data = await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(data.error||"Request failed");
  return data;
}

export default function App(){

  const [theme,setTheme]=useState("black");
  const [activeTab,setActiveTab]=useState("home");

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
  const [selectedTransaction,setSelectedTransaction]=useState(null);
  const [receipts,setReceipts]=useState([]);
  const [receiptPreview,setReceiptPreview]=useState(null);
  const [receiptBusy,setReceiptBusy]=useState(false);
  const [form,setForm]=useState({kind:"expense",amount:"",currency:"MYR",category:"Food & Dining",merchant:"",note:"",date:today(),attachmentId:""});
  const [currencyPreview,setCurrencyPreview]=useState(null);

  const [file,setFile]=useState(null), [error,setError]=useState("");
  const cameraRef=useRef(null), fileRef=useRef(null);

  async function refresh(){ const d=await api("/api/transactions"); setRows(d.transactions); }
  async function refreshReceipts(){
    const d=await api("/api/attachments");
    setReceipts(d.attachments || []);
  }
  async function previewReceipt(receipt){
    setReceiptBusy(true);
    setError("");
    try{
      const response=await fetch(`${API}/api/attachments/${encodeURIComponent(receipt.id)}`,{
        credentials:"include",
        cache:"no-store"
      });

      if(!response.ok){
        let message="Unable to open receipt.";
        try{
          const data=await response.json();
          if(data.error) message=data.error;
        }catch{}
        throw new Error(message);
      }

      const blob=await response.blob();
      const headerType=(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      const blobType=(blob.type || "").split(";")[0].trim().toLowerCase();
      const extension=(receipt.name || "").split(".").pop().toLowerCase();

      const extensionTypes={
        pdf:"application/pdf",
        jpg:"image/jpeg",
        jpeg:"image/jpeg",
        png:"image/png",
        webp:"image/webp",
        heic:"image/heic"
      };

      const mimeType=
        (headerType && headerType!=="application/octet-stream" ? headerType : "") ||
        (blobType && blobType!=="application/octet-stream" ? blobType : "") ||
        extensionTypes[extension] ||
        receipt.mimeType ||
        "";

      if(!blob.size) throw new Error("This receipt file is empty.");

      const url=URL.createObjectURL(blob);

      setReceiptPreview(current=>{
        if(current?.url) URL.revokeObjectURL(current.url);
        return {
          url,
          id:receipt.id,
          name:receipt.name || "Receipt",
          mimeType
        };
      });
    }catch(e){
      setError(e.message || "Unable to open receipt.");
    }finally{
      setReceiptBusy(false);
    }
  }
  function closeReceiptPreview(){
    if(receiptPreview?.url) URL.revokeObjectURL(receiptPreview.url);
    setReceiptPreview(null);
  }
  async function downloadReceipt(receipt){
    try{
      const response=await fetch(`${API}/api/attachments/${encodeURIComponent(receipt.id)}`,{credentials:"include"});
      if(!response.ok) throw new Error("Unable to download receipt.");
      const blob=await response.blob();
      const url=URL.createObjectURL(blob);
      const link=document.createElement("a");
      link.href=url;
      link.download=receipt.name || "receipt";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    }catch(e){
      setError(e.message);
    }
  }
  async function deleteReceipt(receipt){
    if(!window.confirm(`Delete receipt "${receipt.name}"? The transaction will remain.`)) return;
    try{
      await api(`/api/attachments/${encodeURIComponent(receipt.id)}`,{method:"DELETE"});
      setReceipts(current=>current.filter(item=>item.id!==receipt.id));
      await refresh();
    }catch(e){
      setError(e.message);
    }
  }
  useEffect(()=>{ api("/api/auth/me").then(async d=>{setUser(d.user);await refresh();await refreshReceipts();}).catch(()=>{}); },[]);
  useEffect(() => {
    if (resetToken) {
      // Remove the reset token from the address bar immediately.
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);
  useEffect(()=>{if(user){const saved=user.theme||localStorage.getItem(`pl_theme_${user.id}`)||"black";setTheme(saved);document.documentElement.dataset.theme=saved;}},[user]);
  useEffect(()=>{
    const amount = Number(form.amount);

    if (!form.amount || !Number.isFinite(amount) || amount <= 0) {
      setCurrencyPreview(null);
      return;
    }

    if (form.currency === "MYR") {
      setCurrencyPreview({myrAmount:amount,rate:1,loading:false});
      return;
    }

    const controller = new AbortController();
    let active = true;

    setCurrencyPreview({loading:true});

    const timer = setTimeout(async()=>{
      try {
        const result = await api(
          `/api/currency/convert?from=${encodeURIComponent(form.currency)}&amount=${encodeURIComponent(amount)}`,
          {signal:controller.signal}
        );

        if (active) {
          setCurrencyPreview({
            myrAmount:result.myrAmount,
            rate:result.rate,
            loading:false
          });
        }
      } catch (error) {
        if (active && error.name !== "AbortError") {
          setCurrencyPreview({error:error.message,loading:false});
        }
      }
    },350);

    return ()=>{
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  },[form.amount,form.currency]);
  async function changeTheme(value){setTheme(value);document.documentElement.dataset.theme=value;if(user){localStorage.setItem(`pl_theme_${user.id}`,value);try{await api("/api/auth/theme",{method:"PUT",body:JSON.stringify({theme:value})});}catch(e){setError(e.message);}}}

  const totals=useMemo(()=>rows.reduce((a,r)=>{
    const myrAmount = r.myrAmountCents ?? (r.currency==="MYR" || !r.currency ? r.amountCents : 0);
    a[r.kind] += myrAmount;
    return a;
  },{income:0,expense:0}),[rows]);
  const monthlyExpenses=useMemo(()=>{
    const now=new Date();
    const month=now.getMonth();
    const year=now.getFullYear();

    return rows.reduce((total,r)=>{
      if(r.kind!=="expense" || !r.date) return total;

      const date=new Date(`${String(r.date).slice(0,10)}T00:00:00`);
      if(Number.isNaN(date.getTime()) || date.getFullYear()!==year || date.getMonth()!==month) return total;

      const myrAmount = r.myrAmountCents ?? (r.currency==="MYR" || !r.currency ? r.amountCents : 0);
      return total+myrAmount;
    },0);
  },[rows]);
  const analytics=useMemo(()=>{
    const now=new Date();
    const monthStart=new Date(now.getFullYear(),now.getMonth(),1);
    const previousStart=new Date(now.getFullYear(),now.getMonth()-1,1);
    const nextMonthStart=new Date(now.getFullYear(),now.getMonth()+1,1);
    const months=Array.from({length:6},(_,index)=>{
      const date=new Date(now.getFullYear(),now.getMonth()-(5-index),1);
      return {
        key:`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}`,
        label:date.toLocaleDateString("en-MY",{month:"short"}),
        total:0
      };
    });
    const monthByKey=new Map(months.map(month=>[month.key,month]));
    const firstMonthStart=new Date(now.getFullYear(),now.getMonth()-5,1);
    const categories=new Map();
    let currentMonth=0;
    let previousMonth=0;
    let unconvertedCount=0;

    rows.forEach(row=>{
      if(row.kind!=="expense" || !row.date) return;
      const date=new Date(`${String(row.date).slice(0,10)}T00:00:00`);
      if(Number.isNaN(date.getTime())) return;

      const hasMyrValue=row.myrAmountCents!=null || row.currency==="MYR" || !row.currency;
      if(!hasMyrValue){
        if(date>=firstMonthStart && date<nextMonthStart) unconvertedCount++;
        return;
      }
      const amount=Number(row.myrAmountCents ?? row.amountCents ?? 0);
      if(!Number.isFinite(amount) || amount<0) return;

      if(date>=monthStart && date<nextMonthStart){
        currentMonth+=amount;
        const category=row.category||"Other";
        categories.set(category,(categories.get(category)||0)+amount);
      }
      if(date>=previousStart && date<monthStart) previousMonth+=amount;

      const key=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}`;
      const month=monthByKey.get(key);
      if(month) month.total+=amount;
    });

    const categoryList=[...categories.entries()]
      .map(([name,total])=>({name,total}))
      .sort((a,b)=>b.total-a.total);
    const topCategory=categoryList[0]||null;
    const maxMonth=Math.max(1,...months.map(month=>month.total));
    const change=previousMonth>0
      ? ((currentMonth-previousMonth)/previousMonth)*100
      : null;

    return {
      months,
      maxMonth,
      categories:categoryList.slice(0,6),
      topCategory,
      currentMonth,
      previousMonth,
      change,
      unconvertedCount
    };
  },[rows]);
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

      if (authMode === "register") {
        setAuthMode("login");
        setAuth(current => ({...current, password:""}));
        setShowPassword(false);
        setNotice("Your account has been created successfully. Please sign in.");
        return;
      }

      setUser(d.user);
      await refresh();
      await refreshReceipts();
    } catch(e) {
      setError(e.message);
    }
  }
  async function signOut(){await api("/api/auth/logout",{method:"POST"});setUser(null);setRows([]);setReceipts([]);closeReceiptPreview()}
  function openModal(){setForm({kind:"expense",amount:"",currency:"MYR",category:"Food & Dining",merchant:"",note:"",date:today(),attachmentId:""});setFile(null);
    setModal(true)}

async function handleFile(f) {
  if (!f) return;
  setFile(f);
  setError("");
}

async function save(){
setBusy(true);setError("");
    try{
      let attachmentId="";
      if(file){const fd=new FormData();fd.append("file",file);const up=await api("/api/attachments",{method:"POST",body:fd});attachmentId=up.attachment.id;}
      await api("/api/transactions",{method:"POST",body:JSON.stringify({...form,amount:Number(form.amount),attachmentId})});
      setModal(false);await refresh();await refreshReceipts();
    }catch(e){setError(e.message)}finally{setBusy(false)}
  }
  async function remove(id){if(!window.confirm("Delete this transaction? This action cannot be undone."))return;try{await api(`/api/transactions/${id}`,{method:"DELETE"});setSelectedTransaction(null);await refresh();await refreshReceipts()}catch(e){setError(e.message)}}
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
             "Forgot Password" :
             "Reset Password"}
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
             "Send Reset Link" :
             "Reset Password"}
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
            Forgot password?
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
            Create a new account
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
            Already have an account? Sign in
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
            Back to sign in
          </button>
        )}
      </form>


    </main>
  );


  return <main className="app-shell">
    <header className="topbar"><div className="brand"><img className="brand-logo dashboard-brand-logo" src="/icon.svg" alt="Pocketly" /><b>Pocket<span>ly</span></b></div><div className="top-actions"><button className="icon-btn" onClick={signOut} aria-label="Sign out"><LogOut/></button></div></header>
    {activeTab === "home" && <>
    <section className="welcome"><div><p className="eyebrow">{t.overview}</p><h1>{`Welcome back, ${user.displayName}`}</h1><p className="muted">{new Date().toLocaleDateString("en-MY",{weekday:"long",year:"numeric",month:"long",day:"numeric"})}</p></div></section>
    <section className="summary-grid">
      <article className="summary-card balance"><span>Monthly Expenses</span><strong>{money(monthlyExpenses)}</strong><small>MYR - this month</small></article>
      <article className="summary-card"><span><TrendingUp size={16}/> {t.income}</span><strong>{money(totals.income)}</strong></article>
      <article className="summary-card"><span><TrendingDown size={16}/> {t.expenses}</span><strong>{money(totals.expense)}</strong></article>
    </section>
    </>}
    {activeTab === "analytics" && <section className="analytics-section">
      <div className="analytics-heading">
        <div>
          <p className="eyebrow">SPENDING OVERVIEW</p>
          <h2>Spending Analytics</h2>
          <p className="muted">Your expense patterns across the last six months</p>
        </div>
        <span className="analytics-period">6 MONTHS</span>
      </div>
      <div className="analytics-grid">
        <article className="analytics-card trend-card">
          <div className="analytics-card-heading">
            <div><small>EXPENSE TREND</small><h3>Monthly spending</h3></div>
            <strong>{money(analytics.currentMonth)}</strong>
          </div>
          <div className="trend-chart" role="img" aria-label="Monthly expense totals for the last six months">
            {analytics.months.map(month=>(
              <div className="trend-column" key={month.key}>
                <span className="trend-value">{month.total>0?`RM ${new Intl.NumberFormat("en-MY",{notation:"compact",maximumFractionDigits:1}).format(month.total/100)}`:"RM 0.00"}</span>
                <div className="trend-track">
                  <div className="trend-bar" style={{height:`${month.total>0?Math.max(5,(month.total/analytics.maxMonth)*100):0}%`}}/>
                </div>
                <small>{month.label}</small>
              </div>
            ))}
          </div>
          <div className="trend-comparison">
            <span>Compared with last month</span>
            {analytics.change===null ? (
              <strong>{analytics.previousMonth===0?"No previous-month baseline":"ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â"}</strong>
            ) : (
              <strong className={analytics.change>0?"trend-up":analytics.change<0?"trend-down":""}>
                {analytics.change>0?"+":""}{analytics.change.toFixed(1)}%
                <small>{analytics.change>0?" more":analytics.change<0?" less":" no change"}</small>
              </strong>
            )}
          </div>
        </article>
        <article className="analytics-card category-card">
          <div className="analytics-card-heading">
            <div><small>THIS MONTH</small><h3>By category</h3></div>
          </div>
          {analytics.categories.length ? (
            <div className="category-breakdown">
              {analytics.categories.map(category=>(
                <div className="category-item" key={category.name}>
                  <div className="category-label"><span>{category.name}</span><strong>{money(category.total)}</strong></div>
                  <div className="category-track">
                    <div className="category-bar" style={{width:`${analytics.currentMonth>0?(category.total/analytics.currentMonth)*100:0}%`}}/>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="analytics-empty">No expenses recorded this month.</div>
          )}
          {analytics.topCategory&&(
            <div className="top-category">
              <small>TOP SPENDING CATEGORY</small>
              <strong>{analytics.topCategory.name}</strong>
              <span>{money(analytics.topCategory.total)} this month</span>
            </div>
          )}
        </article>
      </div>
      {analytics.unconvertedCount>0&&(
        <p className="analytics-note">
          {analytics.unconvertedCount} foreign-currency expense {analytics.unconvertedCount===1?"record is":"records are"} missing a MYR conversion and {analytics.unconvertedCount===1?"is":"are"} excluded from these totals.
        </p>
      )}
    </section>}
    {activeTab === "home" && <section className="action-grid">
      <button className="action-card gold" onClick={openModal}><Plus/><b>{t.add}</b><small>Manual entry</small></button>
      <button className="action-card" onClick={()=>setActiveTab("receipts")}><ReceiptText/><b>Receipt Vault</b><small>{receipts.length} receipts saved</small></button>
    </section>}
    {activeTab === "receipts" && <section className="receipt-vault receipt-vault-page">
      <div className="modal-head">
        <div>
          <p className="eyebrow">YOUR DOCUMENTS</p>
          <h2>Receipt Vault</h2>
          <small className="muted">Your saved receipts, all in one place.</small>
        </div>
        <span className="count">{receipts.length} receipts</span>
      </div>
      {!receipts.length ? (
        <div className="vault-empty">
          <ReceiptText size={30}/>
          <p>No receipts uploaded yet</p>
          <small>Receipts you upload will be saved here.</small>
        </div>
      ) : (
        <div className="vault-list">
          {receipts.map(receipt=>(
            <article className="vault-row" key={receipt.id}>
              <div className="vault-file-icon"><ReceiptText size={20}/></div>
              <div className="vault-info">
                <b>{receipt.merchant || receipt.name}</b>
                <small>{receipt.transactionDate ? (receipt.transactionDate.includes("-") ? receipt.transactionDate.split("-").reverse().join("/") : receipt.transactionDate) : "Not linked to a transaction"}</small>
                <small className="vault-filename">{receipt.name}</small>
              </div>
              <div className="vault-meta">
                {receipt.amountCents != null ? (
                  <strong>
                    {currencyMoney(receipt.amountCents / 100, receipt.currency || "MYR")}
                    {(receipt.currency || "MYR") !== "MYR" && receipt.myrAmountCents != null && (
                      <small className="currency-subline">ÃƒÂ¢Ã¢â‚¬Â°Ã‹â€  {money(receipt.myrAmountCents)} MYR</small>
                    )}
                  </strong>
                ) : <small>Unlinked</small>}
                <div className="vault-actions">
                  <button type="button" className="vault-btn" title={receiptBusy ? "Opening receipt..." : "Preview"} disabled={receiptBusy} onClick={()=>previewReceipt(receipt)}>{receiptBusy ? <LoaderCircle size={16} className="spin"/> : <Eye size={16}/>}</button>
                  <button type="button" className="vault-btn" title="Download" onClick={()=>downloadReceipt(receipt)}><Upload size={16}/></button>
                  <button type="button" className="vault-btn danger" title="Delete receipt" onClick={()=>deleteReceipt(receipt)}><Trash2 size={16}/></button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>}
    {activeTab === "transactions" && <section className="transactions"><div className="modal-head"><div><p className="eyebrow">ACTIVITY</p><h2>{t.recent}</h2></div><span className="count">{rows.length} records</span></div>
      {!rows.length?<div className="empty"><ReceiptText size={32}/><p>{t.noRows}</p></div>:<div className="table-wrap">{rows.map(r=><div className="transaction-row" key={r.id} role="button" tabIndex={0} onClick={()=>setSelectedTransaction(r)} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setSelectedTransaction(r)}}}><div className={`tx-icon ${r.kind}`}>{r.kind==="income"?<TrendingUp/>:<TrendingDown/>}</div><div className="tx-info"><b>{r.merchant||r.category}</b><small>{r.category} {"\u00b7"} {r.date?.includes("-") ? r.date.split("-").reverse().join("/") : r.date}</small></div><strong className={r.kind}>
  {r.kind==="income"?"+":"\u2212"}{currencyMoney((r.amountCents||0)/100,r.currency||"MYR")}
  {(r.currency||"MYR")!=="MYR"&&r.myrAmountCents!=null&&<small className="currency-subline">ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â°Ãƒâ€¹Ã¢â‚¬Â  {money(r.myrAmountCents)}</small>}
</strong></div>)}</div>}
    </section>}
    {activeTab === "settings" && <section className="settings-section">
      <div className="settings-heading">
        <p className="eyebrow">PREFERENCES</p>
        <h2>Settings</h2>
        <p className="muted">Personalise your Pocketly experience.</p>
      </div>
      <div className="settings-card">
        <div>
          <b>Appearance</b>
          <small>Choose your preferred theme.</small>
        </div>
        <select
          className="theme-select"
          aria-label="Choose theme"
          value={theme}
          onChange={e=>changeTheme(e.target.value)}
        >
          <option value="black">Black &amp; Gold</option>
          <option value="purple">Purple Glass</option>
          <option value="white">White</option>
          <option value="warm">Warm</option>
          <option value="tech">Tech</option>
        </select>
      </div>

    </section>}
    {activeTab === "profile" && <section className="settings-section">
      <div className="settings-heading">
        <p className="eyebrow">YOUR ACCOUNT</p>
        <h2>Profile</h2>
        <p className="muted">Your Pocketly account information.</p>
      </div>
      <div className="settings-card">
        <div>
          <b>Name</b>
          <small>{user.displayName}</small>
        </div>
      </div>
      <div className="settings-card">
        <div>
          <b>Email address</b>
          <small>{user.email}</small>
        </div>
      </div>
      <div className="settings-card">
        <div>
          <b>Account</b>
          <small>Manage your Pocketly session.</small>
        </div>
        <button className="secondary" type="button" onClick={signOut}>
          <LogOut size={16}/> Sign out
        </button>
      </div>
    </section>}
        {modal&&<div className="modal-backdrop" onClick={()=>setModal(false)}><section className="modal" onClick={e=>e.stopPropagation()}><div className="modal-head"><h2>{t.add}</h2><button className="icon-btn" onClick={()=>setModal(false)}><X/></button></div>
      <div className="kind-switch"><button type="button" className={form.kind==="expense"?"selected":""} onClick={()=>setForm({...form,kind:"expense",category:expenseCategories[0]})}>{t.expense}</button><button type="button" className={form.kind==="income"?"selected":""} onClick={()=>setForm({...form,kind:"income",category:incomeCategories[0]})}>{t.income}</button></div>
            <label>{t.amount}
        <div className="amount-currency-row">
          <input type="number" min="0.01" step="0.01" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})} placeholder="0.00"/>
          <select aria-label="Currency" value={form.currency} onChange={e=>setForm({...form,currency:e.target.value})}>
            {supportedCurrencies.map(currency=><option key={currency} value={currency}>{currency}</option>)}
          </select>
        </div>
      </label>
      {currencyPreview&&(
        <div className="currency-preview">
          {currencyPreview.loading ? (
            <small>Converting to MYR...</small>
          ) : currencyPreview.error ? (
            <small className="error">{currencyPreview.error}</small>
          ) : (
            <>
              <span>{currencyMoney(Number(form.amount),form.currency)}</span>
              <strong>MYR equivalent: {currencyMoney(currencyPreview.myrAmount,"MYR")}</strong>
              {form.currency!=="MYR"&&<small>Exchange rate: 1 {form.currency} = {currencyPreview.rate.toFixed(6)} MYR</small>}
            </>
          )}
        </div>
      )}
      <div className="form-grid"><label>{t.category}<select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>{(form.kind==="income"?incomeCategories:expenseCategories).map(category=><option key={category} value={category}>{category}</option>)}</select></label><label>{t.date}<input type="date" value={form.date} onChange={e=>setForm({...form,date:e.target.value})}/></label></div>
      <label>{t.merchant}<input value={form.merchant} onChange={e=>setForm({...form,merchant:e.target.value})}/></label><label>{t.note}<input value={form.note} onChange={e=>setForm({...form,note:e.target.value})}/></label>
      <div className="upload-row">
        <button type="button" className="secondary" onClick={()=>cameraRef.current?.click()}>
          <Camera size={17}/> Scan receipt
        </button>
        <button type="button" className="secondary" onClick={()=>fileRef.current?.click()}>
          <Upload size={17}/> Upload file
        </button>
      </div>
      <input ref={cameraRef} hidden type="file" accept="image/*" capture="environment" onChange={e=>handleFile(e.target.files?.[0])}/>
      <input ref={fileRef} hidden type="file" accept="image/*,.pdf,.heic,application/pdf" onChange={e=>handleFile(e.target.files?.[0])}/>
      {file&&<p className="file-name">{file.name} - {(file.size/1024/1024).toFixed(2)} MB</p>}
      {busy&&<p className="muted"><LoaderCircle className="spin" size={16}/> {t.working}</p>}


      {error&&<p className="error">{error}</p>}
      <div className="modal-actions"><button className="secondary" onClick={()=>setModal(false)}>{t.cancel}</button><button className="primary" disabled={busy||!form.amount} onClick={save}>{t.save}</button></div>
    </section></div>}
    {selectedTransaction&&<div className="modal-backdrop" onClick={()=>setSelectedTransaction(null)}>
      <section className="modal transaction-detail-modal" onClick={e=>e.stopPropagation()}>
        <div className="modal-head">
          <h2>Transaction Details</h2>
          <button className="icon-btn" onClick={()=>setSelectedTransaction(null)}><X/></button>
        </div>
        <div className="transaction-detail-amount">
          <small>{selectedTransaction.kind==="income"?"Income":"Expense"}</small>
          <strong className={selectedTransaction.kind}>
            {selectedTransaction.kind==="income"?"+":"-"}
            {currencyMoney((selectedTransaction.amountCents||0)/100,selectedTransaction.currency||"MYR")}
          {(selectedTransaction.currency||"MYR")!=="MYR"&&selectedTransaction.myrAmountCents!=null&&<small className="currency-subline">ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â°Ãƒâ€¹Ã¢â‚¬Â  {money(selectedTransaction.myrAmountCents)} MYR</small>}
          </strong>
        </div>
        <div className="transaction-detail-grid">
          <div><small>Merchant</small><b>{selectedTransaction.merchant||"Unknown merchant"}</b></div>
          <div><small>Category</small><b>{selectedTransaction.category||"Uncategorized"}</b></div>
          <div><small>Date</small><b>{selectedTransaction.date?.includes("-")?selectedTransaction.date.split("-").reverse().join("/"):selectedTransaction.date||"-"}</b></div>
          <div><small>Currency</small><b>{selectedTransaction.currency||"MYR"}</b></div>
          <div className="detail-note"><small>Note</small><p>{selectedTransaction.note||"No notes added."}</p></div>
        </div>
        {receipts.some(item=>String(item.id)===String(selectedTransaction.attachmentId))&&<button className="secondary detail-receipt-btn" disabled={receiptBusy} onClick={async()=>{ const receipt=receipts.find(item=>String(item.id)===String(selectedTransaction.attachmentId)); if(receipt){setSelectedTransaction(null);await previewReceipt(receipt);} }}>{receiptBusy ? <LoaderCircle size={17} className="spin"/> : <ReceiptText size={17}/>} {receiptBusy ? "Opening receipt..." : "View attached receipt"}</button>}
        <div className="modal-actions">
          <button className="secondary" onClick={()=>setSelectedTransaction(null)}>Close</button><button className="danger-btn" onClick={()=>remove(selectedTransaction.id)}><Trash2 size={16}/> Delete Transaction</button>
        </div>
      </section>
    </div>}
    {receiptPreview&&<div className="modal-backdrop receipt-preview-backdrop" onClick={closeReceiptPreview}>
      <section className="modal receipt-preview-modal" onClick={e=>e.stopPropagation()}>
        <div className="modal-head"><h2>{receiptPreview.name}</h2><button className="icon-btn" onClick={closeReceiptPreview}><X/></button></div>
        {receiptPreview.mimeType==="application/pdf" ? (
          <iframe className="receipt-pdf-preview" src={receiptPreview.url} title="PDF receipt preview" loading="eager" />
        ) : receiptPreview.mimeType?.startsWith("image/") ? (
          <img className="receipt-image-preview" src={receiptPreview.url} alt={receiptPreview.name}/>
        ) : (
          <div className="preview-fallback">Preview is not available for this file type. You can still download it.</div>
        )}
        <div className="modal-actions"><button className="secondary" onClick={()=>downloadReceipt({id:receiptPreview.id,name:receiptPreview.name})}>Download</button><button className="secondary" onClick={closeReceiptPreview}>Close</button></div>
      </section>
    </div>}
    
    <nav className="bottom-nav" aria-label="Main navigation">
      <button type="button" className={activeTab==="home"?"active":""}
        aria-current={activeTab==="home"?"page":undefined}
        onClick={()=>setActiveTab("home")}>
        <House size={19}/><span>Home</span>
      </button>
      <button type="button" className={activeTab==="transactions"?"active":""}
        aria-current={activeTab==="transactions"?"page":undefined}
        onClick={()=>setActiveTab("transactions")}>
        <List size={19}/><span>Transactions</span>
      </button>
      <button type="button" className={activeTab==="analytics"?"active":""}
        aria-current={activeTab==="analytics"?"page":undefined}
        onClick={()=>setActiveTab("analytics")}>
        <ChartNoAxesCombined size={19}/><span>Analytics</span>
      </button>
      <button type="button" className="nav-add"
        onClick={()=>{setActiveTab("home");openModal()}}>
        <span className="nav-add-icon"><Plus size={23}/></span>
        <span>Add Expense</span>
      </button>
      <button type="button" className={activeTab==="receipts"?"active":""}
        aria-current={activeTab==="receipts"?"page":undefined}
        onClick={()=>setActiveTab("receipts")}>
        <ReceiptText size={19}/><span>Receipts</span>
      </button>
      <button type="button" className={activeTab==="settings"?"active":""}
        aria-current={activeTab==="settings"?"page":undefined}
        onClick={()=>setActiveTab("settings")}>
        <Settings size={19}/><span>Settings</span>
      </button>
      <button type="button" className={activeTab==="profile"?"active":""}
        aria-current={activeTab==="profile"?"page":undefined}
        onClick={()=>setActiveTab("profile")}>
        <UserRound size={19}/><span>Profile</span>
      </button>
    </nav>
    <footer>POCKETLY <span>-</span> PRIVATE BY DESIGN</footer>
  </main>;
}
