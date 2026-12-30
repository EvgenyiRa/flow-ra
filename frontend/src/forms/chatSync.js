// Каждый уже открытый участок истории обновляем целиком, сохраняя разрывы после поиска.
// Лимит касается только новых сообщений после последнего открытого участка.
const maxNewPages=15;

// Ответ с историей может уже содержать сообщение, которого ещё нет в таблице.
// Запоминаем события только на время загрузки, отдельно для каждой таблицы и запроса.
const pendingLoads=new WeakMap();
export function beginChatLoad(table) {
  const loads=pendingLoads.get(table) || new Set();
  const load={updates:new Map(),readThrough:0,finish:()=>loads.delete(load)};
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

export function applyChatChanges(rows,load) {
  return rows.map(row=>{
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
  });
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

export function mergeChatSnapshot(before,current,snapshot,load) {
  const now=Date.now();
  // Сначала накладываем события времени загрузки на снимок, чтобы более свежие
  // изменения в current (в т.ч. после load.finish) не откатывались устаревшим load.
  const rows=new Map(applyChatChanges(snapshot.rows,load).map(row=>[row.id,{...row,_timestamp:now}]));
  let hasPrev=snapshot.hasPrev;
  for (const row of current) {
    const old=before.get(row.id);
    if ((row.id<=0) || ((old===row) && (row.stage!==2))) {
      continue;
    }
    const fresh=rows.get(row.id);
    if (!old) {
      // Новое сообщение или параллельная подгрузка истории до начала снимка.
      if (row.id<snapshot.rows[0]?.id) {
        hasPrev=(current[0]?.id===-1);
      }
      if (!fresh) {
        rows.set(row.id,(row.stage===2)?{...row,...deletedMessage}:row);
        continue;
      }
      if ((fresh.stage===2) || (row.stage===2)) {
        Object.assign(fresh,deletedMessage);
      }
      else if (row.state===-1) {
        fresh.state=-1;
      }
      continue;
    }
    if (!fresh) {
      // При изменении прав сообщение могло перестать быть доступным.
      continue;
    }
    if (row.gapBefore!==old.gapBefore) {
      fresh.gapBefore=row.gapBefore;
    }
    // Удаление окончательно, его не может отменить параллельная реакция или правка.
    if ((fresh.stage===2) || (row.stage===2)) {
      Object.assign(fresh,deletedMessage);
      continue;
    }
    for (const field of ['txt','insdate','stage']) {
      if (row[field]!==old[field]) {
        fresh[field]=row[field];
      }
    }
    if ((row.state!==old.state) || ((row.state===-1) && (row.txt===fresh.txt) && (row.insdate===fresh.insdate))) {
      fresh.state=row.state;
    }
    if (row.reacts!==old.reacts) {
      fresh.reacts=mergeReactions(old.reacts,row.reacts,fresh.reacts);
    }
  }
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
