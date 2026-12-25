(async function containerOrder() {
  document.title = 'お昼の予約注文 | THE PEACE';
  const el = id => document.getElementById(id);

  const nav = document.createElement('nav');
  nav.className = 'input-card';
  nav.setAttribute('aria-label', 'その他の予約');
  document.querySelector('header').after(nav);
  nav.innerHTML = '<a href="focaccia-order.html">フォカッチャの予約</a>';

  document.querySelector('.header-tagline').textContent = 'お昼の予約注文（コンテナ受取）';
  document.querySelector('.section-label').textContent = 'お昼のメニュー';
  el('morningStockBanner')?.remove();
  el('cancelBtn')?.remove();
  el('orderNote').placeholder = '例：パンはカットしないでください。';
  document.querySelector('.success-msg').textContent =
    'ご注文ありがとうございます。ご指定の時間にコンテナでお受け取りください。';
  document.querySelector('.back-btn').onclick = () => location.reload();

  const date = el('pickupDate');
  const time = el('pickupTime');
  const button = el('submitBtn');
  const menuList = el('menuList');

  date.onchange = updateTimes;
  button.disabled = true;
  el('submitBtn').querySelector('.btn-label').textContent = 'お昼の予約注文を送る';

  const notice = document.createElement('p');
  notice.setAttribute('role', 'status');
  notice.textContent = '営業日を確認しています…';
  menuList.append(notice);

  let menu = [];
  let receiptId = '';
  let previousBody = '';
  const quantity = new Map();

  const reservationPaused = () => Date.now() >= Date.parse('2026-12-25T00:00:00+09:00') && Date.now() < Date.parse('2026-12-28T00:00:00+09:00');
  const pauseMessage = "12月25日（金）〜27日（日）は、店頭販売のみとなります。ネット予約注文はお休みします。";
  function slots(day) {
    if (day >= '2026-12-25' && day <= '2026-12-27') return [];
    const result = [];
    for (let minute = 660; minute <= 900; minute += 15) {
      const label = Math.floor(minute / 60) + ':' + String(minute % 60).padStart(2, '0');
      if (Date.parse(day + 'T' + label + ':00+09:00') >= Date.now() + 1200000) result.push(label);
    }
    return result;
  }

  function isSoldOutForDay(itemId, day) {
    return day === '2026-12-18' && itemId === 'prosciutto';
  }

  function refreshSoldOutState() {
    for (const item of menu) {
      const input = quantity.get(item.id);
      if (!input) continue;
      const soldOut = isSoldOutForDay(item.id, date.value || '2026-12-18');
      input.disabled = soldOut;
      if (soldOut) input.value = '0';

      const row = input.closest('label');
      const priceEl = row?.querySelector('[data-price]');
      const soldOutEl = row?.querySelector('[data-soldout]');

      if (soldOutEl) soldOutEl.style.display = soldOut ? 'block' : 'none';
      if (priceEl) priceEl.style.display = soldOut ? 'none' : 'block';
    }
    summary();
  }

  function updateTimes() {
    time.replaceChildren(new Option('時間を選んでください', ''));
    for (const label of slots(date.value)) time.add(new Option(label, label));
    time.disabled = time.length === 1;
    refreshSoldOutState();
  }

  function orderItems() {
    return menu
      .map(item => ({id:item.id, count:Number(quantity.get(item.id)?.value || 0)}))
      .filter(item => item.count > 0);
  }

  function pricedOrder() {
    const selected = orderItems().map(sel => ({
      ...sel,
      item: menu.find(m => m.id === sel.id)
    }));

    const sandwichQty = selected
      .filter(x => x.item.sandwich)
      .reduce((sum, x) => sum + x.count, 0);

    let setSlots = sandwichQty;
    let total = 0;

    const rows = selected.map(x => {
      let subtotal = x.item.price * x.count;
      let detail = '';

      if (x.item.setDrink && setSlots > 0) {
        const setCount = Math.min(x.count, setSlots);
        const normalCount = x.count - setCount;
        const setPrice = x.item.setPrice || 150;
        subtotal = setCount * setPrice + normalCount * x.item.price;
        setSlots -= setCount;
        detail = normalCount === 0
          ? '（セット¥' + setPrice + '）'
          : '（セット' + setCount + '・単品' + normalCount + '）';
      }

      total += subtotal;
      return {name:x.item.name, count:x.count, subtotal, detail};
    });

    return {rows, total};
  }

  function summary() {
    const priced = pricedOrder();
    el('orderSummary').style.display = priced.rows.length ? 'block' : 'none';
    el('summaryItems').innerHTML = priced.rows.map(row =>
      '<div class="summary-row"><span>' +
      row.name + ' ×' + row.count + row.detail +
      '</span><span>¥' + row.subtotal.toLocaleString() + '</span></div>'
    ).join('');
    el('summaryTotal').textContent = '¥' + priced.total.toLocaleString();
  }

  if (reservationPaused()) {
    document.querySelector('.header-tagline').textContent = 'ネット予約受付休止中';
    notice.textContent = pauseMessage;
    nav.remove();
    date.disabled = true;
    time.disabled = true;
    document.getElementById('initScreen').classList.add('hide');
    return;
  }
  await initLiff();

  try {
    const config = await (await fetch(GAS_URL + '?type=containerConfig', {cache:'no-store'})).json();
    if (config.type !== 'containerConfig' || !Array.isArray(config.menu)) throw Error();

    menu = config.menu;
    const days = config.days.filter(day => slots(day).length);

    if (!days.length) {
      notice.textContent = '現在、予約できるお昼の営業日はありません。';
      return;
    }

    notice.innerHTML =
      '受取は営業日の11:00〜15:00。ご注文は受取の20分前までです。<br>' +
      'サンド1個につき対象ドリンク1杯を¥150でご注文いただけます。';

    for (const item of menu) {
      const row = document.createElement('label');
      row.className = 'input-card';
      row.style.display = 'block';

      const priceText = item.setDrink
        ? '¥' + item.price.toLocaleString() + '（サンドとセットなら¥' + (item.setPrice || 150) + '）'
        : '¥' + item.price.toLocaleString();

      row.innerHTML =
        '<div style="font-weight:700;margin-bottom:8px;">' + item.name + '</div>' +
        '<div data-price style="font-size:13px;color:#8a7060;margin-bottom:8px;">' + priceText + '</div>' +
        '<div data-soldout style="display:none;font-size:14px;font-weight:800;color:#c0392b;margin-bottom:8px;">本日売り切れ</div>';

      const input = document.createElement('select');
      input.setAttribute('aria-label', item.name + 'の数量');
      for (let n=0; n<=20; n++) input.add(new Option(n + '個', n));
      input.onchange = summary;
      quantity.set(item.id, input);
      row.append(input);
      menuList.append(row);
    }

    days.forEach(day => date.add(new Option(day, day)));
    refreshSoldOutState();
    button.disabled = false;

  } catch {
    notice.textContent = '受付情報を読み込めませんでした。時間をおいて、もう一度開いてください。';
    return;
  }

  button.onclick = async () => {
    if (reservationPaused()) return showError(pauseMessage);
    const items = orderItems();
    const name = el('nameInput').value.trim();

    if (!name || !items.length || !date.value || !time.value) {
      return showError('商品・お名前・受取日時を選んでください。');
    }

    if (!slots(date.value).includes(time.value)) {
      updateTimes();
      return showError('この時間の受付は終了しました。受取時間を選び直してください。');
    }

    const data = {
      type:'containerPickup',
      name,
      lineUserId,
      items,
      day:date.value,
      time:time.value,
      phone:el('phoneInput').value.trim(),
      note:el('orderNote').value.trim()
    };

    const body = JSON.stringify(data);
    if (body !== previousBody) receiptId = crypto.randomUUID();
    previousBody = body;

    button.disabled = true;
    el('errorMsg').classList.remove('show');

    try {
      const result = await (await fetch(GAS_URL, {
        method:'POST',
        body:JSON.stringify({...data, receiptId})
      })).json();

      if (!result.ok) return showError(result.error || '受付できませんでした。');

      el('successDetail').textContent =
        'お昼受取　' + data.day + ' ' + data.time + '　' +
        name + ' 様　¥' + result.total.toLocaleString();

      el('successScreen').classList.add('show');

    } catch {
      showError('受付結果を確認できませんでした。同じ内容のまま再送して確認できます。');
    } finally {
      button.disabled = false;
    }
  };
})();