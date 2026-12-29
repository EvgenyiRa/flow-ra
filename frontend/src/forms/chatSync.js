// Каждый уже открытый участок истории обновляем целиком, сохраняя разрывы после поиска.
// Лимит касается только новых сообщений после последнего открытого участка.
const maxNewPages=15;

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

export function mergeChatSnapshot(before,current,snapshot) {
  const now=Date.now();
  const rows=new Map(snapshot.rows.map(row=>[row.id,{...row,_timestamp:now}]));
  let hasPrev=snapshot.hasPrev;
  for (const row of current) {
    const old=before.get(row.id);
    if ((row.id<=0) || (old===row)) {
      continue;
    }
    if (!old) {
      // Новое сообщение или параллельная подгрузка истории до начала снимка.
      if (row.id<snapshot.rows[0]?.id) {
        hasPrev=(current[0]?.id===-1);
      }
      const fresh=rows.get(row.id);
      if (!fresh) {
        rows.set(row.id,row);
      }
      else if ((fresh.stage===2) || (row.stage===2)) {
        Object.assign(fresh,{stage:2,txt:'',reacts:null,state:-1});
      }
      else if (row.state===-1) {
        fresh.state=-1;
      }
      continue;
    }
    const fresh=rows.get(row.id);
    if (!fresh) {
      // При изменении прав сообщение могло перестать быть доступным.
      continue;
    }
    if (row.gapBefore!==old.gapBefore) {
      fresh.gapBefore=row.gapBefore;
    }
    if (row.state!==old.state) {
      fresh.state=row.state;
    }
    // Удаление окончательно, его не может отменить параллельная реакция или правка.
    if ((fresh.stage===2) || (row.stage===2)) {
      Object.assign(fresh,{stage:2,txt:'',reacts:null,state:-1});
      continue;
    }
    for (const field of ['txt','insdate','stage']) {
      if (row[field]!==old[field]) {
        fresh[field]=row[field];
      }
    }
    if (row.reacts!==old.reacts) {
      fresh.reacts=mergeReactions(old.reacts,row.reacts,fresh.reacts);
    }
  }
  const next=[...rows.values()].sort((a,b)=>a.id-b.id);
  if ((hasPrev) && (next.length)) {
    next.unshift({id:-1,txt:'',type:-1});
  }
  return next;
}
