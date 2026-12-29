/* Blue Matchday web edition: login, saving and moderation on Supabase.
   Gives the page the same claude.use("db" | "user" | "downloads") it already talks to. */
(() => {
  const C = window.BM_CONFIG || {}, $ = id => document.getElementById(id);
  const sb = window.BM_MOCK || (C.url && C.key && window.supabase ? window.supabase.createClient(C.url, C.key, {auth: {flowType: "pkce"}}) : null);
  /* the login round trip drops the #tab, so put it back */
  try{ const h = sessionStorage.getItem("bm-back"); if(h){ sessionStorage.removeItem("bm-back"); if(!location.hash) history.replaceState(null, "", location.pathname + location.search + h); } }catch(e){}
  /* linking Kakao to a nickname account comes back with an error when that Kakao account already has its own record */
  const taken = /identity_already_exists/.test(location.search + location.hash);
  if(taken) history.replaceState(null, "", location.pathname + "#fan/my");
  let me = null, nick = null, club = null, admin = false, anon = false, todo = null;
  const must = r => { if(r.error) throw r.error; return r.data; };
  async function all(make){ const out = []; for(let i = 0; i < 20; i++){ const d = must(await make().range(i * 1000, i * 1000 + 999)); out.push(...d); if(d.length < 1000) break; } return out; }

  const load = {
    /* picks = every club, keyed by match; preds = Chelsea rounds saved before that (read only) */
    async preds(){ const o = {}, put = (r, k) => { (o[r.uid] = o[r.uid] || {uid: r.uid, p: {}}).p[k] = r.h == null ? [r.w] : [r.h, r.a]; };
      const [old, now] = await Promise.all([all(() => sb.from("preds").select("uid,md,h,a").order("uid").order("md")), all(() => sb.from("picks").select("uid,mk,h,a,w").order("uid").order("mk"))]);
      old.forEach(r => put(r, r.md)); now.forEach(r => put(r, r.mk)); return o; },
    async chat(){ if(C.chat === "closed") return {}; const o = {}, room = async (tks, n) => tks.length ? must(await sb.from("posts").select("id,uid,tk,t,lab,hidden,created_at").in("hidden", admin ? [false, true] : [false]).in("tk", tks).order("created_at", {ascending: false}).limit(n)) : [];
      const d = (await Promise.all([room(window.BM_TK || [], 200), room(["ALL"], 150)])).flat().sort((x, y) => x.created_at < y.created_at ? 1 : -1);
      d.reverse().forEach(r => { const m = (o[r.uid] = o[r.uid] || {uid: r.uid, m: {}}).m; (m[r.tk] = m[r.tk] || []).push([Date.parse(r.created_at), r.t, r.lab, r.id, r.hidden]); }); return o; }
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
      const old = cur(c).p || {}, on = Object.entries(v.p), old1 = k => /^\d+$/.test(k);
      const rows = on.filter(([k, x]) => x && !old1(k) && !same(x, old[k])).map(([mk, x]) => ({uid: me, mk, w: x.length === 1 ? x[0] : x[0] > x[1] ? 0 : x[0] === x[1] ? 1 : 2, h: x.length === 1 ? null : x[0], a: x.length === 1 ? null : x[1]}));
      /* null = taken back */
      for(const [k, x] of on) if(x === null && k in old) must(await (old1(k) ? sb.from("preds").delete().eq("uid", me).eq("md", +k) : sb.from("picks").delete().eq("uid", me).eq("mk", k)));
      if(rows.length) must(await sb.from("picks").upsert(rows, {onConflict: "uid,mk"}));
      await refresh(c); }})
  };
  const user = {id: async () => me, async profiles(ids){ const o = {};
    for(let i = 0; i < ids.length; i += 100) must(await sb.from("profiles").select("id,nick,club").in("id", ids.slice(i, i + 100))).forEach(r => { o[r.id] = {name: r.nick, club: r.club}; });
    return o; }};
  const downloads = {async save({filename, data}){ const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], {type: "text/calendar"}));
    const a = document.createElement("a"); a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 10000); }};

  const ready = (async () => {
    if(!sb) return;
    const s = (await sb.auth.getSession()).data?.session; if(!s) return;
    me = s.user.id; anon = !!s.user.is_anonymous;
    const p = must(await sb.from("profiles").select("id,nick,club").in("id", [me])); nick = p[0]?.nick || null; club = p[0]?.club || null;
    admin = !!must(await sb.from("admins").select("uid"))?.length;
  })().catch(() => { me = null; });
  window.claude = {use: async n => { if(n === "downloads") return downloads; await ready; return !sb ? null : n === "db" ? db : n === "user" ? user : null; }};

  window.WEB = {
    admin: () => admin,
    nick: () => nick,
    async counts(mks){ return must(await sb.rpc("pick_counts", {mks})) || []; },
    hint: () => !sb ? "" : !(me && nick) ? "로그인 없이 닉네임만 정하면 돼요." : `<span><b>${nick}</b> 님으로 저장돼요</span>` + (anon ? `<button data-ac="keep">기록 지키기</button>` : ""),
    async ban(id){ must(await sb.rpc("ban_author", {p: id})); await refresh("chat"); },
    async restore(id){ must(await sb.rpc("restore_post", {p: id})); await refresh("chat"); },
    async post(tk, t, lab){ if(C.chat === "closed") throw new Error("closed"); must(await sb.from("posts").insert({tk: String(tk), t, lab})); await refresh("chat"); },
    async unpost(id){ must(await sb.from("posts").delete().eq("id", id)); await refresh("chat"); },
    async report(id){ const r = await sb.from("reports").insert({post: id}); if(r.error && r.error.code !== "23505") throw r.error; await refresh("chat"); }
  };

  /* -- account bar and dialog -- */
  const say = t => { $("ac-msg").textContent = t; };
  function open(mode){ const d = $("acdlg");
    $("ac-h").textContent = {start: "닉네임만 정하면 끝", keep: "기록 지키기", login: "카카오로 이어하기", nick: nick ? "닉네임 바꾸기" : "닉네임 정하기", bye: "탈퇴하기"}[mode];
    $("ac-p").textContent = {start: "로그인 없이 바로 참여해요. 이메일이나 전화번호는 받지 않아요.",
      keep: "지금은 예측 기록이 이 기기에만 이어져요. 카카오를 연결해 두면 폰을 바꿔도 그대로 이어서 쓸 수 있어요. 안 해도 괜찮아요.",
      login: anon ? "이 카카오 계정에는 이미 다른 기록이 있어요. 그 기록으로 들어가면 지금 닉네임으로 남긴 기록은 이어지지 않아요." : "카카오로 참여했던 기록을 그대로 이어서 써요.", nick: "2~12자, 한글·영문·숫자로 정해 주세요. 다른 팬들에게 이 이름만 보여요.", bye: "닉네임과 예측, 채팅 글이 모두 지워지고 되돌릴 수 없어요."}[mode];
    const first = !nick && mode !== "bye"; $("ac-agree").hidden = !first; $("ac-old").hidden = mode !== "start"; $("ac-nick").hidden = mode !== "nick" && mode !== "start"; $("ac-no").textContent = mode === "keep" ? "나중에 할게요" : "닫기"; $("ac-nick").value = nick || "";
    $("ac-go").textContent = {start: "시작하기", keep: "카카오 연결하기", login: "카카오로 들어가기", nick: "저장하기", bye: "모두 지우고 탈퇴"}[mode]; $("ac-go").dataset.mode = mode; $("ac-go").className = "fz-save " + mode; say(""); if(!d.open) d.showModal(); }
  const why = e => e?.code === "23505" ? "이미 쓰고 있는 닉네임이에요." : e?.code === "23514" ? "쓸 수 없는 닉네임이에요. 2~12자, 한글·영문·숫자만 가능해요." : e?.status === 429 ? "지금 새로 참여하는 사람이 많아요. 잠시 후 다시 해 주세요." : "처리하지 못했어요. 잠시 후 다시 해 주세요.";
  /* first nickname: make an account without a login, then carry on with whatever was pressed */
  async function join(v){
    if(!/^[가-힣A-Za-z0-9_]{2,12}$/.test(v)) throw {code: "23514"};
    if(!me){ const r = await sb.auth.signInAnonymously(); if(r.error) throw r.error; me = r.data.user.id; anon = true; }
    must(await sb.from("profiles").insert(window.BM_CLUB ? {nick: v, club: window.BM_CLUB} : {nick: v})); nick = v; club = window.BM_CLUB || null; bar(); $("acdlg").close();
    document.dispatchEvent(new Event("bm-me")); const k = todo; todo = null;
    setTimeout(() => { if(k?.startsWith("pick:")) [...document.querySelectorAll("[data-pk]")].find(b => b.dataset.f === k.slice(5))?.click(); if(k === "chat" && $("thr-text").value.trim()) $("thr-form").requestSubmit(); }, 80);
  }
  async function kakao(link){ try{ sessionStorage.setItem("bm-back", "#fan/my"); }catch(e){}
    const o = {provider: "kakao", options: {redirectTo: location.origin + location.pathname, scopes: "profile_nickname"}};
    const r = await (link ? sb.auth.linkIdentity(o) : sb.auth.signInWithOAuth(o)); if(r.error) throw r.error; }
  async function go(){ const mode = $("ac-go").dataset.mode, b = $("ac-go"); b.disabled = true;
    try{
      const v = $("ac-nick").value.trim();
      if(mode === "login") await kakao(false);
      if(mode === "keep") await kakao(true);
      if(mode === "start" || (mode === "nick" && !nick)) await join(v);
      else if(mode === "nick"){ must(await sb.from("profiles").update({nick: v}).eq("id", me)); location.reload(); }
      if(mode === "bye"){ must(await sb.rpc("delete_me")); await sb.auth.signOut({scope: "local"}); location.reload(); }
    }catch(e){ say(why(e)); } finally{ b.disabled = false; } }
  const need = e => { if(!sb || (me && nick)) return; e.preventDefault(); e.stopImmediatePropagation(); const pb = e.target.closest("[data-pk]"); todo = pb ? "pick:" + pb.dataset.f : e.target.closest("#thr-form") ? "chat" : null; open(me ? "nick" : "start"); };
  addEventListener("click", e => { if(e.target.closest?.("[data-pk],#thr-send,.tm-r")) need(e); }, true);
  addEventListener("submit", e => { if(e.target.id === "thr-form") need(e); }, true);
  function bar(){ const a = $("acct"); if(!a) return; if(!sb){ a.hidden = true; return; }
    if(me){ a.innerHTML = `<span></span><button data-ac="nick">${nick ? "닉네임 바꾸기" : "닉네임 정하기"}</button>${anon ? `<button data-ac="keep">기록 지키기</button>` : `<button data-ac="out">로그아웃</button>`}<button data-ac="bye">탈퇴</button>`; a.firstChild.textContent = nick ? `${nick} 님` : "닉네임을 정해 주세요"; }
    else a.innerHTML = `<span>닉네임만 정하면 ${C.chat === "closed" ? "예측에" : "예측과 채팅에"} 참여할 수 있어요.</span><button data-ac="start">닉네임 정하기</button>`; }
  document.addEventListener("DOMContentLoaded", async () => {
    $("ac-go").onclick = go; $("ac-no").onclick = () => $("acdlg").close();
    $("ac-old").onclick = () => open("login"); $("ac-nick").onkeydown = e => { if(e.key === "Enter" && !e.isComposing) go(); };
    await ready; bar(); if(!sb) return;
    /* the ranking and the chat show which club a fan follows */
    if(me && nick && window.BM_CLUB && club !== window.BM_CLUB) sb.from("profiles").update({club: window.BM_CLUB}).eq("id", me).then(r => { if(!r.error) club = window.BM_CLUB; });
    document.addEventListener("click", async e => { const m = e.target.closest?.("[data-ac]")?.dataset.ac; if(m === "start" || m === "nick") todo = null; if(m === "out"){ await sb.auth.signOut({scope: "local"}); location.reload(); } else if(m) open(m); });
    if(me && !nick) open("nick"); else if(taken && anon) open("login");
  });
})();
