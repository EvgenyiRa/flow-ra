// Каждый уже открытый участок истории обновляем целиком, сохраняя разрывы после поиска.
// Лимит касается только новых сообщений после последнего открытого участка.
const maxNewPages=15;

// Ответ с историей может уже содержать сообщение, которого ещё нет в таблице.
// Запоминаем события только на время загрузки, отдельно для каждой таблицы и запроса.
const pendingLoads=new WeakMap();
export function beginChatLoad(table) {
  const loads=pendingLoads.get(table) || new Set();
  const load={
    updates:new Map(),
    readThrough:0,
    finish:()=>{
      if (loads.delete(load)) {
        // React заменяет массив строк при изменениях. Сохраняем границу между
        // событиями во время загрузки и правками после неё до вызова setState.
        load.rowsAtFinish=table.state?.rows;
      }
    }
  };
  loads.add(load);
  pendingLoads.set(table,loads);
  return load;
}

export const deletedMessage=Object.freeze({stage:2,txt:'',reacts:null,state:-1});

export function recordChatChange(table,ids,fields,readThrough=0) {
  for (const load of pendingLoads.get(table) || []) {
    if (readThrough>0) {
      load.readThrough=Math.max(load.readThrough,readThrough);
      for (const [id,update] of load.updates) {
        if (id<=readThrough) {
          update.state=-1;
        }
      }
    }
    for (const id of ids) {
      const update=load.updates.get(id);
      if (update?.stage!==2) {
        load.updates.set(id,{...update,...fields});
      }
    }
  }
}

function applyChatChange(row,load) {
  const update=load?.updates.get(row.id);
  let next=row;
  if ((row.stage===2) || (update?.stage===2)) {
    if ((row.stage!==2) || (row.state!==-1) || (row.txt!=='') || (row.reacts!==null)) {
      next={...row,...deletedMessage};
    }
  }
  else if ((row.id>0) && (row.id<=load?.readThrough)) {
    // Правка после «Прочитать всё» снова делает конкретное сообщение непрочитанным.
    next={...row,state:-1,...update};
  }
  else if (update) {
    next={...row,...update};
  }
  if ((row.parent_type===1) && (load?.updates.get(row.parent_id)?.stage===2)) {
    next={...next,stage_p:2,txt_p:''};
  }
  return next;
}

export function applyChatChanges(rows,load) {
  return rows.map(row=>applyChatChange(row,load));
}

export async function readChatSnapshot(groupId,before,getMsgs,active) {
  const tail=await getMsgs({groupId});
  if ((!active()) || (tail?.err) || (!Array.isArray(tail?.rows))) {
    return null;
  }
  const rows=[],ranges=[];
  const tailStart=tail.rows[0]?.id;
  let hasPrev=(tail.prev===1),gapBeforeTail=false;
  for (const row of before.values()) {
    if ((!tailStart) || (row.id>=tailStart)) {
      gapBeforeTail=(row.gapBefore===true);
      break;
    }
    if ((!ranges.length) || (row.gapBefore)) {
      ranges.push({start:row.id,lastKnown:row.id});
    }
    else {
      ranges[ranges.length-1].lastKnown=row.id;
    }
  }

  for (const range of ranges) {
    const extend=(range===ranges.at(-1)) && (!gapBeforeTail);
    const lastId=(extend)?tailStart:range.lastKnown+1;
    let cursor=range.start,newPages=0;
    while (cursor<lastId) {
      const page=await getMsgs({groupId,lastId,targetId:cursor});
      if ((!active()) || (page?.err) || (!Array.isArray(page?.rows))) {
        return null;
      }
      if (!page.rows.length) {
        break;
      }
      if (!rows.length) {
        hasPrev=(page.prev===1);
      }
      if ((rows.length) && (cursor===range.start)) {
        rows.push({...page.rows[0],gapBefore:true},...page.rows.slice(1));
      }
      else {
        rows.push(...page.rows);
      }
      if (page.next!==1) {
        break;
      }
      const last=page.rows.at(-1).id;
      if ((!Number.isSafeInteger(last)) || (last<cursor)) {
        return null;
      }
      if ((last>range.lastKnown) && (++newPages>=maxNewPages)) {
        gapBeforeTail=true;
        break;
      }
      cursor=last+1;
    }
  }
  if ((rows.length) && (gapBeforeTail) && (tail.rows.length)) {
    rows.push({...tail.rows[0],gapBefore:true},...tail.rows.slice(1));
  }
  else {
    rows.push(...tail.rows);
  }
  return {rows,hasPrev};
}

// Накладываем только изменившиеся пары эмодзи/пользователь. Сервер мог уже учесть событие.
function mergeReactions(before,current,fresh) {
  const result={...fresh};
  for (const emoji of new Set([...Object.keys(before || {}),...Object.keys(current || {})])) {
    const old=new Set(before?.[emoji]),now=new Set(current?.[emoji]),users=new Set(result[emoji]);
    for (const id of old) {
      if (!now.has(id)) {
        users.delete(id);
      }
    }
    for (const id of now) {
      if (!old.has(id)) {
        users.add(id);
      }
    }
    if (users.size) {
      result[emoji]=[...users];
    }
    else {
      delete result[emoji];
    }
  }
  return (Object.keys(result).length)?result:null;
}

// getMsgs возвращает время версии из PostgreSQL в UTC. Сравнение строк сохраняет
// микросекунды. Время рассылки WebSocket с датой из БД не сравниваем.
const historyTime=/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,6})?\+00$/;

function mergeCurrentRows(rows,before,current,load) {
  for (const row of current) {
    const old=before.get(row.id);
    if ((row.id<=0) || ((old===row) && (row.stage!==2) && (row.stage_p!==2))) {
      continue;
    }
    const fresh=rows.get(row.id);
    if (!fresh) {
      // Добавляем только новые строки. Ранее открытые могли стать недоступны.
      if (!old) {
        // К поздней строке из завершённого запроса применимо только окончательное удаление.
        const deleted=load?.updates.get(row.id)?.stage===2;
        const changes=((!load?.rowsAtFinish) || (deleted))?load:undefined;
        rows.set(row.id,{...applyChatChange(row,changes)});
      }
      continue;
    }
    // Само сообщение, на которое ответили, может быть за пределами загруженной истории.
    if ((row.parent_type===1) && (row.stage_p===2)) {
      Object.assign(fresh,{stage_p:2,txt_p:''});
    }
    if ((old) && (row.gapBefore!==old.gapBefore)) {
      fresh.gapBefore=row.gapBefore;
    }
    // Удаление окончательно, его не может отменить параллельная реакция или правка.
    if ((fresh.stage===2) || (row.stage===2)) {
      Object.assign(fresh,deletedMessage);
      continue;
    }
    if (!old) {
      // Время версии меняется и при правке текста, и при добавлении или снятии реакции.
      if ((historyTime.test(row.insdate)) && (historyTime.test(fresh.insdate))) {
        if (row.insdate>fresh.insdate) {
          fresh.txt=row.txt;
          fresh.insdate=row.insdate;
          fresh.state=row.state;
          fresh.reacts=row.reacts;
        }
        // В пределах одной версии доставка (1 → 2) и прочтение (→ -1) необратимы.
        else if ((row.insdate===fresh.insdate) && ((row.state===-1) || ((fresh.state===1) && (row.state===2)))) {
          fresh.state=row.state;
        }
      }
      else if ((row.state===-1) && (row.txt===fresh.txt)) {
        fresh.state=-1;
      }
      continue;
    }
    // Текст, дата и статус относятся к одной правке. Текст мог снова стать исходным.
    const edited=(row.txt!==old.txt) || (row.insdate!==old.insdate);
    if (edited) {
      fresh.txt=row.txt;
      fresh.insdate=row.insdate;
    }
    if (row.stage!==old.stage) {
      fresh.stage=row.stage;
    }
    if ((row.state!==old.state) || ((edited) && (row.state!==undefined))) {
      fresh.state=row.state;
    }
    if (row.reacts!==old.reacts) {
      fresh.reacts=mergeReactions(old.reacts,row.reacts,fresh.reacts);
    }
  }
}

export function mergeChatSnapshot(before,current,snapshot,load) {
  const now=Date.now();
  const rows=new Map(snapshot.rows.map(row=>[row.id,{...row,_timestamp:now}]));
  const atFinish=load?.rowsAtFinish;
  if (atFinish) {
    // Не возвращаем строки, уже убранные из таблицы к моменту setState.
    const visible=(atFinish===current)?null:new Set(current.map(row=>row.id));
    mergeCurrentRows(rows,before,(visible)?atFinish.filter(row=>visible.has(row.id)):atFinish);
  }
  // События запроса относятся и к строкам, которые пришли только по WebSocket.
  for (const [id,row] of rows) {
    rows.set(id,applyChatChange(row,load));
  }
  // Если таблица с тех пор изменилась, применяем только более поздние события.
  if (current!==atFinish) {
    const previous=(atFinish)?new Map(atFinish.map(row=>[row.id,row])):before;
    mergeCurrentRows(rows,previous,current,load);
  }
  const loadedEarlier=current.some(row=>(row.id>0) && (row.id<snapshot.rows[0]?.id) && (!before.has(row.id)));
  const hasPrev=(loadedEarlier)?(current[0]?.id===-1):snapshot.hasPrev;
  const next=[...rows.values()].map(row=>{
    if ((row.parent_type===1) && ((rows.get(row.parent_id)?.stage===2) || (load?.updates.get(row.parent_id)?.stage===2))
        && ((row.stage_p!==2) || (row.txt_p!==''))) {
      return {...row,stage_p:2,txt_p:''};
    }
    return row;
  }).sort((a,b)=>a.id-b.id);
  if ((hasPrev) && (next.length)) {
    next.unshift({id:-1,txt:'',type:-1});
  }
  return next;
}
