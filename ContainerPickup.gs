// THE PEACE お昼・コンテナ受取
// 既存の注文用 Apps Script に、このファイルを追加して使用する。
// doGet(e) 内の先頭付近：
// if (e.parameter.type === 'containerConfig') return containerConfig_();
// doPost(e) で data を作った直後：
// if (data.type === 'containerPickup') return saveContainerPickup_(data);

const CONTAINER_MENU = [
  {id:'pork', name:'プルドポークサンド', price:650, sandwich:true},
  {id:'pork_cheese', name:'プルドポークサンド＆チーズ', price:750, sandwich:true},
  {id:'pork_carrot', name:'プルドポークサンド＆キャロットラペ', price:900, sandwich:true},
  {id:'pork_carrot_cheese', name:'プルドポークサンド＆キャロットラペ＆チェダーチーズ', price:1000, sandwich:true},
  {id:'pork_double', name:'プルドポークサンド ダブルサイズ', price:900, sandwich:true},
  {id:'pork_double_cheese', name:'プルドポークサンド ダブルサイズ＆チーズ', price:1000, sandwich:true},
  {id:'salmon', name:'厚切りスモークサーモン＆クリームチーズ', price:900, sandwich:true},
  {id:'prosciutto', name:'生ハム＆モッツァレラ バジルペースト', price:900, sandwich:true},
  {id:'focaccia', name:'フォカッチャ 2個入り', price:500},
  {id:'hotcoffee', name:'コーヒー（HOT）', price:300, setDrink:true},
  {id:'icecoffee', name:'コーヒー（ICE）', price:300, setDrink:true},
  {id:'hottea', name:'紅茶（HOT）', price:300, setDrink:true},
  {id:'icetea', name:'紅茶（ICE）', price:300, setDrink:true},
  {id:'cola', name:'コーラ', price:300, setDrink:true},
  {id:'consomme', name:'コンソメスープ', price:300}
];

const CONTAINER_SET_DRINK_PRICE = 150;

function setupContainerPickup() {
  const ss = SpreadsheetApp.openById(SS_ID);
  let sheet = ss.getSheetByName('コンテナ設定');

  if (!sheet) {
    sheet = ss.insertSheet('コンテナ設定');
    sheet.getRange('A1:C1').setValues([['営業日','商品','税込価格（円）']]);
    sheet.getRange('A2:A').setNumberFormat('yyyy-mm-dd');
    sheet.setFrozenRows(1);
  }

  sheet.getRange(2, 2, CONTAINER_MENU.length, 2).setValues(
    CONTAINER_MENU.map(item => [item.name, item.price])
  );
}

function containerSettings_(ss) {
  const sheet = ss.getSheetByName('コンテナ設定');
  if (!sheet) throw Error('現在コンテナ受取の準備中です。');

  const rowCount = Math.max(sheet.getLastRow() - 1, CONTAINER_MENU.length);
  const values = sheet.getRange(2, 1, rowCount, 3).getValues();

  const days = values
    .map(row => row[0] instanceof Date
      ? Utilities.formatDate(row[0], ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd')
      : String(row[0] || '').trim())
    .filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day));

  const menu = CONTAINER_MENU.map(spec => {
    const row = values.find(row => String(row[1] || '').trim() === spec.name);
    const sheetPrice = Number(row && row[2]);
    const price = Number.isSafeInteger(sheetPrice) && sheetPrice > 0 ? sheetPrice : spec.price;

    return {
      id: spec.id,
      name: spec.name,
      price,
      sandwich: Boolean(spec.sandwich),
      setDrink: Boolean(spec.setDrink),
      setPrice: spec.setDrink ? CONTAINER_SET_DRINK_PRICE : null
    };
  });

  return {
    type:'containerConfig',
    days:[...new Set(days)].sort(),
    menu
  };
}

function containerConfig_() {
  try {
    return jsonOutput_(containerSettings_(SpreadsheetApp.openById(SS_ID)));
  } catch (err) {
    return jsonOutput_({ok:false, error:err.message});
  }
}

function priceContainerItems_(selected) {
  const sandwichQty = selected
    .filter(x => x.item.sandwich)
    .reduce((sum, x) => sum + x.count, 0);

  let setSlots = sandwichQty;
  let total = 0;
  const lines = [];

  selected.forEach(({item, count}) => {
    let subtotal = item.price * count;
    let label = item.name + ' ×' + count;

    if (item.setDrink && setSlots > 0) {
      const setCount = Math.min(count, setSlots);
      const normalCount = count - setCount;
      subtotal = setCount * CONTAINER_SET_DRINK_PRICE + normalCount * item.price;
      setSlots -= setCount;

      if (normalCount === 0) {
        label += '（セット¥' + CONTAINER_SET_DRINK_PRICE + '）';
      } else {
        label += '（セット' + setCount + '・単品' + normalCount + '）';
      }
    }

    total += subtotal;
    lines.push(label + '　¥' + subtotal);
  });

  return {total, lines};
}

function saveContainerPickup_(data) {
  const lock = LockService.getScriptLock();

  if (!lock.tryLock(10000)) {
    return jsonOutput_({ok:false, error:'混み合っています。同じ内容で再送してください。'});
  }

  try {
    const ss = SpreadsheetApp.openById(SS_ID);
    const sheet = ss.getSheetByName('注文記録');

    if (!/^[0-9a-f-]{36}$/i.test(String(data.receiptId || ''))) {
      throw Error('受付番号を確認できません。');
    }

    if (sheet.getLastRow() >= 2) {
      const found = sheet
        .getRange(2, 13, sheet.getLastRow() - 1, 1)
        .createTextFinder(data.receiptId)
        .matchEntireCell(true)
        .findNext();

      if (found) {
        return jsonOutput_({
          ok:true,
          total:Number(sheet.getRange(found.getRow(), 7).getValue()) || 0
        });
      }
    }

    const config = containerSettings_(ss);
    const pickup = Date.parse(data.day + 'T' + data.time + ':00+09:00');

    if (
      !config.days.includes(data.day) ||
      !/^(1[1-4]:(00|15|30|45)|15:00)$/.test(data.time) ||
      !Number.isFinite(pickup) ||
      pickup < Date.now() + 20 * 60000
    ) {
      throw Error('この受取日時の受付は終了しています。');
    }

    if (
      data.day === '2026-12-18' &&
      Array.isArray(data.items) &&
      data.items.some(item => item && item.id === 'prosciutto' && Number(item.count) > 0)
    ) {
      throw Error('生ハム＆モッツァレラ バジルペーストは本日売り切れです。');
    }

    const name = String(data.name || '').trim();

    if (
      !name ||
      name.length > 20 ||
      !Array.isArray(data.items) ||
      !data.items.length ||
      data.items.length > CONTAINER_MENU.length
    ) {
      throw Error('お名前と商品を確認してください。');
    }

    const seen = new Set();
    const selected = data.items.map(({id, count}) => {
      const item = config.menu.find(m => m.id === id);
      const qty = Number(count);

      if (
        !item ||
        seen.has(id) ||
        !Number.isInteger(qty) ||
        qty < 1 ||
        qty > 20
      ) {
        throw Error('商品と数量を確認してください。');
      }

      seen.add(id);
      return {item, count:qty};
    });

    const priced = priceContainerItems_(selected);
    const phone = String(data.phone || '').trim().slice(0, 15);
    const note = String(data.note || '').trim().slice(0, 120);
    const safeCell = value => /^[=+@-]/.test(value) ? "'" + value : value;

    const storedLines = priced.lines.slice();
    if (phone) storedLines.push('電話：' + phone);
    if (note) storedLines.push('備考：' + note);

    const replyToken = Utilities.getUuid();

    sheet.appendRow([
      new Date(),
      'コンテナ受取',
      safeCell(name),
      data.day,
      data.time,
      storedLines.join('\n'),
      priced.total,
      safeCell(String(data.lineUserId || '')),
      '',
      '',
      '',
      replyToken,
      data.receiptId
    ]);

    const newRow = sheet.getLastRow();
    setupReplyControlsForRow_(sheet, newRow);

    const replyUrl =
      'https://rk63kimura-dev.github.io/mps-site/reply.html' +
      '?row=' + encodeURIComponent(newRow) +
      '&token=' + encodeURIComponent(replyToken) +
      '&name=' + encodeURIComponent(name);

    const ownerMessage = [
      '🥪 お昼の予約注文！',
      '━━━━━━━━━━━━',
      '👤 ' + name + ' 様',
      '🕐 受取 ' + data.day + ' ' + data.time,
      '━━━━━━━━━━━━',
      priced.lines.join('\n'),
      note ? '📝 備考：' + note : '',
      '━━━━━━━━━━━━',
      '💰 合計　¥' + priced.total,
      '',
      '📩 このお客様に返信',
      replyUrl
    ].filter(Boolean).join('\n');

    sendLine(OWNER_ID, ownerMessage);
    sendGmail('お昼の予約注文！', ownerMessage);

    const customerUserId = String(data.lineUserId || '');
    if (customerUserId) {
      const customerMessage = [
        name + ' 様',
        '',
        'お昼のご予約ありがとうございます😊',
        '',
        priced.lines.join('\n'),
        '',
        '💰 合計　¥' + priced.total,
        '🕐 受取 ' + data.day + ' ' + data.time,
        note ? '📝 備考：' + note : '',
        '',
        'ご来店お待ちしております！',
        'THE PEACE'
      ].join('\n');

      sendLine(customerUserId, customerMessage);
    }

    SpreadsheetApp.flush();
    return jsonOutput_({ok:true, total:priced.total});

  } catch (err) {
    return jsonOutput_({ok:false, error:err.message});
  } finally {
    lock.releaseLock();
  }
}
