(() => {
  'use strict';

  const STORAGE_KEY = 'pharmCardsDataV1';
  const state = {
    data: null,
    topicId: '',
    a: null,
    b: null,
    revealed: false,
    seen: new Map(),
    recent: [],
    pendingData: null,
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    main: $('main'),
    empty: $('empty'),
    cards: $('cards'),
    topic: $('topic-select'),
    importInput: $('import-input'),
    emptyImport: $('empty-import'),
    checkUpdate: $('check-update'),
    aName: $('a-name'),
    aKind: $('a-kind'),
    aTopic: $('a-topic'),
    aAliases: $('a-aliases'),
    bName: $('b-name'),
    cHidden: $('c-hidden'),
    cContent: $('c-content'),
    cStatus: $('c-status'),
    reveal: $('reveal'),
    redrawA: $('redraw-a'),
    redrawB: $('redraw-b'),
    draw: $('draw'),
    status: $('status'),
    subtitle: $('subtitle'),
    toast: $('toast'),
    cardC: $('card-c'),
  };

  // --------------------------------------------------------------- helpers

  function setStatus(text) {
    els.status.textContent = text;
  }

  let toastTimer = 0;
  function toast(message, isError = false) {
    els.toast.textContent = message;
    els.toast.classList.toggle('error', Boolean(isError));
    els.toast.classList.remove('hidden');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => els.toast.classList.add('hidden'), 2600);
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function inline(text) {
    return escapeHtml(text)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  }

  function markdown(text) {
    const lines = String(text ?? '').replace(/\r\n/g, '\n').trim().split('\n');
    const out = [];
    let listType = '';
    const closeList = () => {
      if (listType) {
        out.push(`</${listType}>`);
        listType = '';
      }
    };
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) {
        closeList();
        continue;
      }
      const bullet = line.match(/^[-*]\s+(.*)$/);
      if (bullet) {
        if (listType !== 'ul') {
          closeList();
          out.push('<ul>');
          listType = 'ul';
        }
        out.push(`<li>${inline(bullet[1])}</li>`);
        continue;
      }
      const numbered = line.match(/^\d+[.、]\s+(.*)$/);
      if (numbered) {
        if (listType !== 'ol') {
          closeList();
          out.push('<ol>');
          listType = 'ol';
        }
        out.push(`<li>${inline(numbered[1])}</li>`);
        continue;
      }
      closeList();
      out.push(`<p>${inline(line)}</p>`);
    }
    closeList();
    return out.join('');
  }

  function categoryName(id) {
    const all = [
      ...(state.data?.categories?.drawable || []),
      ...(state.data?.categories?.extras || []),
    ];
    return all.find((item) => item.id === id)?.name || id;
  }

  function bLabel(card, id) {
    return card?.bLabels?.[id] || categoryName(id);
  }

  function chapterName(id) {
    return state.data?.chapters?.find((item) => item.id === id)?.name || '';
  }

  function kindName(kind) {
    return kind === 'class' ? '药物类别' : '药名';
  }

  function shortVersion(data) {
    return String(data?.contentVersion || '').slice(0, 8) || '未标版本';
  }

  function dataTime(data) {
    const time = Date.parse(data?.generatedAt || '');
    return Number.isFinite(time) ? time : 0;
  }

  function cardNames(cards, limit = 4) {
    const names = cards.map((card) => card.name);
    if (names.length <= limit) return names.join('、');
    return `${names.slice(0, limit).join('、')} 等 ${names.length} 张`;
  }

  function diffData(oldData, newData) {
    const oldCards = new Map((oldData?.cards || []).map((card) => [card.id, card]));
    const newCards = new Map((newData?.cards || []).map((card) => [card.id, card]));
    const added = [];
    const changed = [];
    const removed = [];
    for (const [id, card] of newCards) {
      if (!oldCards.has(id)) added.push(card);
      else if (oldCards.get(id).rev !== card.rev) changed.push(card);
    }
    for (const [id, card] of oldCards) {
      if (!newCards.has(id)) removed.push(card);
    }
    const oldVersion = oldData?.contentVersion || '';
    const newVersion = newData?.contentVersion || '';
    return {
      added,
      changed,
      removed,
      total: added.length + changed.length + removed.length,
      versionChanged: oldVersion !== newVersion,
    };
  }

  function hasDataChanges(diff) {
    return Boolean(diff && (diff.total > 0 || diff.versionChanged));
  }

  function changeSummary(current, incoming, diff) {
    const lines = [
      `手机当前：${current ? shortVersion(current) : '无题库'} · ${current?.cards?.length || 0} 张`,
      `新题库：${shortVersion(incoming)} · ${incoming.cards.length} 张`,
      '',
      `新增 ${diff.added.length} 张，修改 ${diff.changed.length} 张，删除 ${diff.removed.length} 张。`,
    ];
    if (diff.added.length) lines.push(`新增：${cardNames(diff.added)}`);
    if (diff.changed.length) lines.push(`修改：${cardNames(diff.changed)}`);
    if (diff.removed.length) lines.push(`删除：${cardNames(diff.removed)}`);
    lines.push('', '导入后会替换手机上的题库，并把 C 卡恢复为隐藏。确定吗？');
    return lines.join('\n');
  }

  function applyData(data, source) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    state.pendingData = null;
    state.topicId = '';
    useData(data, source);
  }

  async function fetchRemoteData() {
    const response = await fetch('./data.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`服务器返回 ${response.status}`);
    return validateData(await response.json());
  }

  // --------------------------------------------------------------- data

  function validateData(data) {
    if (!data || typeof data !== 'object') throw new Error('题库不是 JSON 对象');
    if (data.schema !== 1 && data.schemaVersion !== 1) {
      throw new Error('题库版本不兼容（需要 schema=1）');
    }
    if (!Array.isArray(data.chapters) || !Array.isArray(data.cards)) {
      throw new Error('题库缺少 chapters 或 cards');
    }
    if (!Array.isArray(data.categories?.drawable) || data.categories.drawable.length === 0) {
      throw new Error('题库缺少 B 词条库');
    }
    const topicIds = new Set(data.chapters.map((item) => item.id));
    const drawable = new Set(data.categories.drawable.map((item) => item.id));
    const seen = new Set();
    for (const card of data.cards) {
      if (!card || typeof card.id !== 'string' || !card.id) throw new Error('卡片缺少 id');
      if (seen.has(card.id)) throw new Error(`卡片 id 重复：${card.id}`);
      seen.add(card.id);
      if (!card.name) throw new Error(`卡片 ${card.id} 缺少名称`);
      if (!topicIds.has(card.topicId)) throw new Error(`卡片 ${card.id} 的专题不存在`);
      if (!card.answers || typeof card.answers !== 'object') {
        throw new Error(`卡片 ${card.id} 缺少 answers`);
      }
      const labels = card.bLabels && typeof card.bLabels === 'object' ? card.bLabels : {};
      for (const key of Object.keys(card.answers)) {
        if (!drawable.has(key) && !(key in labels)) {
          throw new Error(`卡片 ${card.id} 含未知 B 词条：${key}`);
        }
      }
      for (const key of Object.keys(labels)) {
        if (!Object.hasOwn(card.answers, key)) {
          throw new Error(`卡片 ${card.id} 的自定义 B 缺少答案：${key}`);
        }
      }
    }
    return data;
  }

  function useData(data, source) {
    state.data = validateData(data);
    state.a = null;
    state.b = null;
    state.revealed = false;
    state.seen = new Map();
    state.recent = [];
    if (!state.data.chapters.some((item) => item.id === state.topicId)) state.topicId = '';
    buildTopicSelect();
    els.empty.classList.add('hidden');
    els.cards.classList.remove('hidden');
    els.subtitle.textContent = source || '先回忆，再翻面';
    drawNewSet();
    refreshControls();
  }

  async function loadData() {
    let local = null;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) local = validateData(JSON.parse(raw));
    } catch (error) {
      console.warn('本地题库不可用：', error);
      window.localStorage.removeItem(STORAGE_KEY);
    }

    let remote = null;
    try {
      remote = await fetchRemoteData();
    } catch (error) {
      console.warn('远程题库不可用：', error);
    }

    if (local) {
      useData(local, '已加载导入题库');
      if (remote && remote.contentVersion !== local.contentVersion && dataTime(remote) >= dataTime(local)) {
        state.pendingData = remote;
        toast(`发现新题库 ${shortVersion(remote)}，点右上角“更新”查看`);
      }
      return;
    }

    if (remote) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(remote));
      useData(remote, '已加载构建题库');
      return;
    }

    showEmpty();
  }

  function showEmpty() {
    els.empty.classList.remove('hidden');
    els.cards.classList.add('hidden');
    els.draw.disabled = true;
    els.topic.innerHTML = '<option value="">全部已开放</option>';
    setStatus('未导入题库');
    els.subtitle.textContent = '先回忆，再翻面';
  }

  async function importFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const data = validateData(JSON.parse(text));
      if (state.data) {
        const diff = diffData(state.data, data);
        if (!hasDataChanges(diff)) {
          toast(`题库已是最新（${shortVersion(data)}）`);
          return;
        }
        if (!window.confirm(changeSummary(state.data, data, diff))) return;
      }
      applyData(data, '已导入题库');
      toast(`已导入 ${data.cards.length} 张卡（${shortVersion(data)}）`);
    } catch (error) {
      toast(`导入失败：${error.message}`, true);
    }
  }

  async function checkUpdate() {
    let remote = state.pendingData;
    try {
      remote = await fetchRemoteData();
    } catch (error) {
      if (!remote) {
        toast(`检查更新失败：${error.message}`, true);
        return;
      }
    }
    if (!state.data) {
      applyData(remote, '已加载构建题库');
      toast(`已加载 ${remote.cards.length} 张卡（${shortVersion(remote)}）`);
      return;
    }
    const diff = diffData(state.data, remote);
    if (!hasDataChanges(diff)) {
      state.pendingData = null;
      toast(`已是最新（${shortVersion(state.data)}）`);
      return;
    }
    const older = dataTime(remote) < dataTime(state.data);
    const message = `${changeSummary(state.data, remote, diff)}${older ? '\n\n注意：服务器上的题库比手机里的旧。' : ''}`;
    if (!window.confirm(message)) return;
    applyData(remote, '已更新题库');
    toast(`已更新到 ${shortVersion(remote)}`);
  }

  // --------------------------------------------------------------- picking

  function availableCards() {
    return (state.data?.cards || []).filter((card) => {
      if (state.topicId && card.topicId !== state.topicId) return false;
      return Object.keys(card.answers || {}).length > 0;
    });
  }

  function weightOf(card) {
    const base = Number.isFinite(card.weight) && card.weight > 0 ? card.weight : (card.stars || 3);
    const novelty = state.seen.has(card.id) ? 1 : 2;
    const recent = state.recent.includes(card.id) ? 0.1 : 1;
    return base * novelty * recent;
  }

  function pickWeighted(items, weightFn) {
    if (!items.length) return null;
    const weights = items.map(weightFn);
    const total = weights.reduce((sum, value) => sum + value, 0);
    if (!Number.isFinite(total) || total <= 0) {
      return items[Math.floor(Math.random() * items.length)];
    }
    let roll = Math.random() * total;
    for (let index = 0; index < items.length; index += 1) {
      roll -= weights[index];
      if (roll <= 0) return items[index];
    }
    return items[items.length - 1];
  }

  function pickA(excludeId) {
    let pool = availableCards();
    if (excludeId && pool.length > 1) pool = pool.filter((card) => card.id !== excludeId);
    return pickWeighted(pool, weightOf);
  }

  function pickB(card, excludeId) {
    if (!card) return null;
    let keys = Object.keys(card.answers || {});
    if (excludeId && keys.length > 1) keys = keys.filter((key) => key !== excludeId);
    if (!keys.length) return null;
    return keys[Math.floor(Math.random() * keys.length)];
  }

  function commit(a, b, countA = true) {
    state.a = a;
    state.b = b;
    state.revealed = false;
    if (a && countA) {
      state.seen.set(a.id, (state.seen.get(a.id) || 0) + 1);
      state.recent.push(a.id);
      if (state.recent.length > 3) state.recent.shift();
    }
    render();
  }

  function drawNewSet() {
    const a = pickA(null);
    if (!a) {
      state.a = null;
      state.b = null;
      render();
      return;
    }
    commit(a, pickB(a, null));
  }

  function redrawA() {
    if (!state.a) return drawNewSet();
    const a = pickA(state.a.id);
    if (!a) return;
    const b = state.b && a.answers?.[state.b] ? state.b : pickB(a, null);
    commit(a, b);
  }

  function redrawB() {
    if (!state.a) return;
    const b = pickB(state.a, state.b);
    if (!b) return;
    commit(state.a, b, false);
  }

  // --------------------------------------------------------------- render

  function buildTopicSelect() {
    const current = state.topicId;
    els.topic.innerHTML = '<option value="">全部已开放</option>';
    for (const chapter of state.data?.chapters || []) {
      const option = document.createElement('option');
      option.value = chapter.id;
      option.textContent = chapter.name;
      els.topic.append(option);
    }
    els.topic.value = state.data?.chapters.some((item) => item.id === current) ? current : '';
    state.topicId = els.topic.value;
  }

  function refreshControls() {
    const hasData = Boolean(state.data);
    const pool = availableCards();
    els.draw.disabled = !hasData || pool.length === 0;
    els.redrawA.disabled = !state.a;
    els.redrawB.disabled = !state.a;
    if (!hasData) return;
    const label = state.topicId ? chapterName(state.topicId) : '全部已开放';
    const combos = (state.data.cards || []).reduce((sum, card) => {
      if (state.topicId && card.topicId !== state.topicId) return sum;
      return sum + Object.keys(card.answers || {}).length;
    }, 0);
    setStatus(`${pool.length} 张可抽卡 · ${combos} 个组合 · ${label}`);
    if (pool.length === 0) {
      els.subtitle.textContent = '这个专题还没有可抽的卡';
    } else {
      els.subtitle.textContent = `题库 ${state.data.cards.length} 张 · v${shortVersion(state.data)}`;
    }
  }

  function render() {
    if (!state.data) return;
    const a = state.a;
    const b = state.b;

    if (a) {
      els.aName.textContent = a.name;
      els.aKind.textContent = kindName(a.kind);
      els.aTopic.textContent = chapterName(a.topicId);
      els.aAliases.textContent = (a.aliases || []).length ? `又名：${a.aliases.join('、')}` : '';
    } else {
      els.aName.textContent = '—';
      els.aKind.textContent = '药';
      els.aTopic.textContent = '';
      els.aAliases.textContent = '';
    }

    if (a && b) {
      els.bName.textContent = bLabel(a, b);
    } else {
      els.bName.textContent = '—';
    }

    els.cStatus.textContent = state.revealed ? '已显示' : '隐藏';
    els.cStatus.classList.toggle('pill-green', !state.revealed);
    els.cHidden.classList.toggle('hidden', state.revealed || !a || !b);
    els.cContent.classList.toggle('hidden', !state.revealed);
    if (!a || !b) {
      els.cHidden.classList.remove('hidden');
      els.cContent.classList.add('hidden');
      els.cHidden.innerHTML = '<div class="c-placeholder">先抽一张 A 和 B</div>';
    } else if (!state.revealed) {
      els.cHidden.innerHTML = `
        <button id="reveal" class="reveal-btn" type="button">
          <span class="reveal-icon">◉</span>
          点击显示答案
          <small>先自己说一遍，再翻面</small>
        </button>`;
      $('reveal').addEventListener('click', reveal);
    }

    if (state.revealed && a && b) renderAnswer(a, b);
    refreshControls();
  }

  function block(title, text) {
    if (!text) return '';
    return `<section class="answer-block">
      <h3>${escapeHtml(title)}</h3>
      <div class="answer-text">${markdown(text)}</div>
    </section>`;
  }

  function renderAnswer(a, b) {
    const answer = a.answers?.[b] || '';
    const label = bLabel(a, b);
    const extras = a.extras || {};
    const other = extras.other || '';
    const extraBlocks = (state.data.categories.extras || [])
      .filter((item) => item.id !== 'other')
      .map((item) => block(item.name, extras[item.id]))
      .join('');
    els.cContent.innerHTML = `
      <div class="c-headline">
        <span>${escapeHtml(a.name)}</span>
        <span class="c-arrow">×</span>
        <span>${escapeHtml(label)}</span>
      </div>
      ${answer ? block(label, answer) : '<p class="muted">这道题还没有答案，先在录入器补上。</p>'}
      ${extraBlocks}
      <section class="answer-block other-block">
        <h3>其他</h3>
        <div class="answer-text">${other ? markdown(other) : '<p class="muted">无</p>'}</div>
      </section>
      <button id="hide-answer" class="ghost-btn hide-btn" type="button">收起答案</button>`;
    $('hide-answer').addEventListener('click', hideC);
  }

  function reveal() {
    state.revealed = true;
    render();
  }

  function hideC() {
    state.revealed = false;
    render();
  }

  // --------------------------------------------------------------- events

  els.topic.addEventListener('change', () => {
    state.topicId = els.topic.value;
    if (state.a && state.topicId && state.a.topicId !== state.topicId) {
      drawNewSet();
    } else {
      render();
    }
  });

  els.draw.addEventListener('click', drawNewSet);
  els.redrawA.addEventListener('click', redrawA);
  els.redrawB.addEventListener('click', redrawB);
  els.checkUpdate.addEventListener('click', checkUpdate);

  els.importInput.addEventListener('change', (event) => {
    importFile(event.target.files?.[0]);
    event.target.value = '';
  });
  els.emptyImport.addEventListener('change', (event) => {
    importFile(event.target.files?.[0]);
    event.target.value = '';
  });

  els.cardC.addEventListener('click', (event) => {
    if (state.revealed && !event.target.closest('button')) hideC();
  });

  window.addEventListener('keydown', (event) => {
    if (event.key === ' ' && !event.target.closest('button, input, select, textarea')) {
      event.preventDefault();
      if (state.revealed) hideC();
      else if (state.a && state.b) reveal();
    }
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js')
        .then(async () => {
          await navigator.serviceWorker.ready;
          if (!navigator.serviceWorker.controller) {
            await new Promise((resolve) => {
              const timer = setTimeout(resolve, 2000);
              navigator.serviceWorker.addEventListener('controllerchange', () => {
                clearTimeout(timer);
                resolve();
              }, { once: true });
            });
          }
          // 让受控页面再拉一次题库，把 data.json 放进 SW 的数据缓存。
          // 只预热，不改变当前正在看的题库。
          fetchRemoteData().catch(() => {});
        })
        .catch((error) => {
          console.warn('Service Worker 未注册：', error);
        });
    });
  }

  loadData();
})();
