/* Blue Matchday web edition: login, saving and moderation on Supabase.
   Gives the page the same claude.use("db" | "user" | "downloads") it already talks to. */
(() => {
  const C = window.BM_CONFIG || {}, $ = id => document.getElementById(id);
  const sb = window.BM_MOCK || (C.url && C.key && window.supabase ? window.supabase.createClient(C.url, C.key, {auth: {flowType: "pkce"}}) : null);
  /* the login round trip drops the #tab, so put it back */
  try{ const h = sessionStorage.getItem("bm-back"); if(h){ sessionStorage.removeItem("bm-back"); if(!location.hash) history.replaceState(null, "", location.pathname + location.search + h); } }catch(e){}
  let me = null, nick = null, admin = false;
  const must = r => { if(r.error) throw r.error; return r.data; };
  async function all(make){ const out = []; for(let i = 0; i < 20; i++){ const d = must(await make().range(i * 1000, i * 1000 + 999)); out.push(...d); if(d.length < 1000) break; } return out; }

  const load = {
    /* picks = every club, keyed by match; preds = Chelsea rounds saved before that (read only) */
    async preds(){ const o = {}, put = (r, k) => { (o[r.uid] = o[r.uid] || {uid: r.uid, p: {}}).p[k] = [r.h, r.a]; };
      const [old, now] = await Promise.all([all(() => sb.from("preds").select("uid,md,h,a").order("uid").order("md")), all(() => sb.from("picks").select("uid,mk,h,a").order("uid").order("mk"))]);
      old.forEach(r => put(r, r.md)); now.forEach(r => put(r, r.mk)); return o; },
    async chat(){ const o = {}; const d = must(await sb.from("posts").select("id,uid,tk,t,lab,created_at").eq("hidden", false).in("tk", window.BM_TK || []).order("created_at", {ascending: false}).limit(300));
      d.reverse().forEach(r => { const m = (o[r.uid] = o[r.uid] || {uid: r.uid, m: {}}).m; (m[r.tk] = m[r.tk] || []).push([Date.parse(r.created_at), r.t, r.lab, r.id]); }); return o; }
  };
  const subs = {}, last = {};
  async function refresh(c){ if(!subs[c]) return;
    try{ const o = await load[c](), j = JSON.stringify(o); if(j === last[c]) return; last[c] = j;
      subs[c].ok({docs: Object.entries(o).map(([id, v]) => ({id, data: () => v})), metadata: {fromCache: false}}); }
    catch(e){ if(last[c] === undefined) subs[c].bad?.(e); } }
  const shown = id => !document.hidden && !$(id)?.closest("section")?.hidden;
  setInterval(() => { if(shown("thr")) refresh("chat"); }, 8000);
  setInterval(() => { if(!document.hidden){ refresh("preds"); } }, 300000);

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const cur = c => JSON.parse(last[c] || "{}")[me] || {};
  const db = {
    collection: c => ({onSnapshot(ok, bad){ subs[c] = {ok, bad}; refresh(c); }}),
    doc: path => ({async set(v){
      const c = path.split("/")[0]; if(c !== "preds") throw new Error("read only");
      const old = cur(c).p || {}, rows = Object.entries(v.p).filter(([k, x]) => !/^\d+$/.test(k) && !same(x, old[k])).map(([mk, x]) => ({uid: me, mk, h: x[0], a: x[1]}));
      if(rows.length) must(await sb.from("picks").upsert(rows, {onConflict: "uid,mk"}));
      await refresh(c); }})
  };
  const user = {id: async () => me, async profiles(ids){ const o = {};
    for(let i = 0; i < ids.length; i += 100) must(await sb.from("profiles").select("id,nick").in("id", ids.slice(i, i + 100))).forEach(r => { o[r.id] = {name: r.nick}; });
    return o; }};
  const downloads = {async save({filename, data}){ const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], {type: "text/calendar"}));
    const a = document.createElement("a"); a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 10000); }};

  const ready = (async () => {
    if(!sb) return;
    const s = (await sb.auth.getSession()).data?.session; if(!s) return;
    me = s.user.id;
    const p = must(await sb.from("profiles").select("id,nick").in("id", [me])); nick = p[0]?.nick || null;
    admin = !!must(await sb.from("admins").select("uid"))?.length;
  })().catch(() => { me = null; });
  window.claude = {use: async n => { if(n === "downloads") return downloads; await ready; return !sb ? null : n === "db" ? db : n === "user" ? user : null; }};

  window.WEB = {
    admin: () => admin,
    async post(tk, t, lab){ must(await sb.from("posts").insert({tk: String(tk), t, lab})); await refresh("chat"); },
    async unpost(id){ must(await sb.from("posts").delete().eq("id", id)); await refresh("chat"); },
    async report(id){ const r = await sb.from("reports").insert({post: id}); if(r.error && r.error.code !== "23505") throw r.error; await refresh("chat"); }
  };

  /* -- account bar and dialog -- */
  const say = t => { $("ac-msg").textContent = t; };
  function open(mode){ const d = $("acdlg");
    $("ac-h").textContent = {login: "로그인하고 참여하기", nick: nick ? "닉네임 바꾸기" : "닉네임 정하기", bye: "탈퇴하기"}[mode];
    $("ac-p").textContent = {login: "예측과 채팅을 남기려면 카카오 계정으로 로그인해 주세요. 보기만 할 때는 필요 없어요.", nick: "2~12자, 한글·영문·숫자로 정해 주세요. 다른 팬들에게 이 이름만 보여요.", bye: "계정과 예측, 채팅 글이 모두 지워지고 되돌릴 수 없어요."}[mode];
    $("ac-agree").hidden = mode !== "login"; $("ac-nick").hidden = mode !== "nick"; $("ac-nick").value = nick || "";
    $("ac-go").textContent = {login: "카카오로 로그인", nick: "저장하기", bye: "모두 지우고 탈퇴"}[mode]; $("ac-go").dataset.mode = mode; $("ac-go").className = "fz-save " + mode; say(""); if(!d.open) d.showModal(); }
  const why = e => e?.code === "23505" ? "이미 쓰고 있는 닉네임이에요." : e?.code === "23514" ? "쓸 수 없는 닉네임이에요. 2~12자, 한글·영문·숫자만 가능해요." : "처리하지 못했어요. 잠시 후 다시 해 주세요.";
  async function go(){ const mode = $("ac-go").dataset.mode, b = $("ac-go"); b.disabled = true;
    try{
      if(mode === "login"){ if(!$("ac-ok").checked){ say("위 내용을 확인하고 체크해 주세요."); return; }
        try{ sessionStorage.setItem("bm-back", location.hash); }catch(e){}
        const r = await sb.auth.signInWithOAuth({provider: "kakao", options: {redirectTo: location.origin + location.pathname, scopes: "profile_nickname"}}); if(r.error) throw r.error; }
      if(mode === "nick"){ const v = $("ac-nick").value.trim(); must(nick ? await sb.from("profiles").update({nick: v}).eq("id", me) : await sb.from("profiles").insert({nick: v})); location.reload(); }
      if(mode === "bye"){ must(await sb.rpc("delete_me")); await sb.auth.signOut({scope: "local"}); location.reload(); }
    }catch(e){ say(why(e)); } finally{ b.disabled = false; } }
  const need = e => { if(!sb || (me && nick)) return; e.preventDefault(); e.stopImmediatePropagation(); open(me ? "nick" : "login"); };
  addEventListener("click", e => { if(e.target.closest?.("#fz-psave,#thr-send,.tm-r")) need(e); }, true);
  addEventListener("submit", e => { if(e.target.id === "thr-form") need(e); }, true);
  document.addEventListener("DOMContentLoaded", async () => {
    $("ac-go").onclick = go; $("ac-no").onclick = () => $("acdlg").close();
    await ready; const a = $("acct"); if(!sb){ a.hidden = true; return; }
    if(me){ a.innerHTML = `<span></span><button data-ac="nick">닉네임</button><button data-ac="out">로그아웃</button><button data-ac="bye">탈퇴</button>`; a.firstChild.textContent = nick ? `${nick} 님` : "닉네임을 정해 주세요"; }
    else a.innerHTML = `<span>로그인하면 예측과 채팅에 참여할 수 있어요.</span><button data-ac="login">로그인</button>`;
    a.addEventListener("click", async e => { const m = e.target.dataset?.ac; if(m === "out"){ await sb.auth.signOut({scope: "local"}); location.reload(); } else if(m) open(m); });
    if(me && !nick) open("nick");
  });
})();
