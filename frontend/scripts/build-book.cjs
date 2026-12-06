const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');

const root=path.resolve(__dirname,'../..');
const read=(file)=>fs.readFileSync(path.join(root,file),'utf8');
const source=read('conversation-2026-11-05-220151.txt').split(/\r?\n/);
const figureLabels=require('./book-translations/figure-labels.cjs');
const editions=[
  {lang:'ru',label:'Русский',short:'RU',file:'book',...require('./book-translations/ru-interface.cjs')},
  {lang:'en',label:'English',short:'EN',file:'book-en',...require('./book-translations/en-interface.cjs')},
  {lang:'zh',label:'中文',short:'中文',file:'book-zh',...require('./book-translations/zh-interface.cjs')}
];
const figureSpecs=[
  ['2.1','> чёрный ящик → вход-сигнал','fig01_black_box','Чёрный ящик. Сравнение наблюдаемого выхода с предсказанием определяет ошибку и поправку модели.'],
  ['4.5','Несогласованность является указанием','fig02_ai_scheme','Схема изучения языковой модели. Четыре проекции связывают функции, потоки, сценарии и данные.'],
  ['7.2','**Условие ортогональности.**','fig03_orthogonality','Ортогональность. Каждая проекция отвечает на собственный вопрос об одном объекте.'],
  ['7.2','**Условие проверяемости.**','fig04_testability','Проверяемость. Предсказание каждой проекции сопоставляется с фактом и получает свой статус проверки.'],
  ['7.2','**Условие несведения.**','fig05_choice','Несведение до момента выбора. При переходе к действию указывают выбранную проекцию и те, которые отложили.']
];
const tableTitles={
  'Параметр':'Параметры сигнала',
  'Уровень':'Лестница детализации',
  'Сторона ICOM':'Контекстная диаграмма «Ответить на сообщение»',
  'Шаг':'Процедура применения метода',
  'Тип':'Классификация ошибок',
  '№':'Проверка семи предсказаний',
  'Сущность':'Сущности и связи',
  'Признак':'Признаки развития системы',
  'Причина у автора':'Сопоставление причин развития навыков LLM',
  'Война':'Оценки смертей и атрибуция в диалоге',
  'Parameter':'Signal parameters',
  'Level':'Ladder of detail',
  'ICOM side':'“Reply to a Message” context diagram',
  'Step':'Application procedure',
  'Type':'Classification of errors',
  'No.':'Verification of seven predictions',
  'Entity':'Entities and relationships',
  'Indicator':'Indicators of system development',
  'Author’s factor':'Comparing explanations for the development of LLM skills',
  'War':'Estimates of deaths and attribution in the dialogue',
  '参数':'信号参数',
  '层级':'细化阶梯',
  'ICOM 侧':'“回复消息”情境图',
  '步骤':'应用程序',
  '类型':'误差分类',
  '编号':'七项预测的验证',
  '实体':'实体及关系',
  '指标':'系统发展指标',
  '作者列出的原因':'对照大语言模型能力发展的不同解释',
  '战争':'对话中的死亡人数估计与归因'
};
const authorDefinitionStarts={
  ru:'Объёмное мышление — такой уровень',
  en:'Multidimensional thinking is a level of thinking',
  zh:'多维思考是人、人工智能'
};

function escapeHtml(text){
  return text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}
function inline(text){
  const tokens=/`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+|#[a-z][a-z0-9-]*)\)|\*\*([^*]+)\*\*|\*([^*\s][^*]*?)\*|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?])/g;
  const html=[];
  let end=0;
  for (const match of text.matchAll(tokens)){
    html.push(escapeHtml(text.slice(end,match.index)));
    const [,code,label,href,bold,italic,url]=match;
    if (code){
      const value='<code>'+escapeHtml(code)+'</code>';
      html.push((code==='conversation-2026-11-05-220151.txt:34')?'<a href="#author-definition">'+value+'</a>':value);
    } else if (href || url){
      html.push('<a href="'+escapeHtml(href || url)+'">'+escapeHtml(label || url)+'</a>');
    } else {
      const tag=(bold)?'strong':'em';
      html.push('<'+tag+'>'+escapeHtml(bold || italic)+'</'+tag+'>');
    }
    end=match.index+match[0].length;
  }
  return html.join('')+escapeHtml(text.slice(end));
}

const illustrations=new Map();
function renderFigure(index,edition){
  const [,,file,originalCaption]=figureSpecs[index];
  const {lang}=edition;
  const caption=(lang==='ru')?originalCaption:edition.figureCaptions[index];
  let svg=read('illustrations/'+file+'.svg');
  if (lang!=='ru'){
    const languageIndex=(lang==='en')?0:1;
    svg=svg.replace(/(<text\b[^>]*>)([^<]*)(<\/text>)/g,(match,opening,label,closing)=>{
      if (!/[А-Яа-яЁё]/.test(label)) return match;
      const translations=figureLabels[label];
      assert(translations?.[languageIndex],'Нет перевода подписи '+file+': '+label);
      return opening+escapeHtml(translations[languageIndex])+closing;
    });
  }
  const [,width,height]=svg.match(/width="(\d+)" height="(\d+)"/);
  const id='figure-'+(index+1);
  const slug=file.replace(/^fig\d+_/,'').replaceAll('_','-');
  const url='/illustrations/'+((lang==='ru')?'':lang+'/')+slug+'.svg';
  assert(!illustrations.has(url),'Повтор иллюстрации '+url);
  illustrations.set(url,svg);
  return `<figure id="${id}"><div class="plate" tabindex="0" aria-label="${escapeHtml(caption)}">
<img loading="lazy" width="${width}" height="${height}" src="${url}" alt="${escapeHtml(caption)}"></div>
<figcaption id="${id}-caption"><b>${escapeHtml(edition.figureLabel)} ${index+1}</b> ${escapeHtml(caption)}
<a class="enlarge" href="#${id}">${escapeHtml(edition.enlargeFigure)}</a><a class="reduce" href="#${id}-caption">${escapeHtml(edition.reduceFigure)}</a></figcaption></figure>`;
}
function renderTable(lines){
  const split=(line)=>(line.startsWith('|'))?line.slice(1,-1).split('|').map(cell=>cell.trim()):line.split('\t');
  const [header,...rows]=lines.filter(line=>!/^\|[\s:|-]+\|$/.test(line)).map(split);
  const title=tableTitles[header[0]] || header.join(' · ');
  const cell=(tag,value,scope)=>'<'+tag+scope+'>'+inline(value)+'</'+tag+'>';
  const body=rows.map(row=>{
    assert.equal(row.length,header.length,'Количество ячеек в таблице «'+title+'»');
    return '<tr>'+row.map((value,i)=>(i===0)?cell('th',value,' scope="row"'):cell('td',value,'')).join('')+'</tr>';
  });
  return '<div class="table-scroll" tabindex="0" role="region" aria-label="'+escapeHtml(title)+'"><table><caption>'+escapeHtml(title)+'</caption><thead><tr>'+
    header.map(value=>cell('th',value,' scope="col"')).join('')+'</tr></thead><tbody>\n'+body.join('\n')+'\n</tbody></table></div>';
}

const chapters=[];
const fixedTitles=new Map([
  ['Предисловие от ИИ','preface-ai'],
  ['Предисловие от автора','preface-author'],
  ['Заключение от автора и пояснение некоторых механизмов ИИ','conclusion']
]);
for (const raw of source){
  const title=raw.trimEnd();
  const part=title.match(/^Часть (\d+)\. /);
  let id=fixedTitles.get(title);
  if (part) id=(title.startsWith('Часть 6. Техническая.'))?'technical':'part-'+part[1];
  if (title.startsWith('Последняя часть. ')) id='last-part';
  if (id){
    assert(!chapters.some(item=>item.id===id),'Повтор раздела '+id);
    chapters.push({id,title,lines:[]});
  } else if (chapters.length){
    chapters.at(-1).lines.push(raw.trimEnd());
  } else {
    assert(!title,'Текст до первого раздела');
  }
}

const speaker=/^(Автор(?: \([^)]*\))?|Я|Психолог|Пациент|Терапевт|ИИ|Ассистент|Author(?: \([^)]*\))?|I|Psychologist|Patient|Therapist|AI|Assistant|作者(?:（[^）]*）)?|我|心理学家|患者|来访者|治疗师|人工智能|助手)[:：]/;
const authorLabels=/^(?:Автор|Author|作者)/;
const listItem=/^(?:([-•])|(\d+)[.)])\s+(.+)/;
const isTable=line=>(line.startsWith('|') && line.endsWith('|')) || line.includes('\t');
const isRule=line=>/^(?:-{3,}|─{3,}|\*{3,})$/.test(line);
const isQuote=line=>/^[│>]/.test(line);
function renderChapter({id,title,lines},edition){
  const body=[];
  const sections=[];
  const technical=(id==='technical');
  let subsection='';
  let authorBlock=false;
  let paragraph=[];
  let list='';
  const closeList=()=>{
    if (list) body.push('</'+list+'>');
    list='';
  };
  function flush(){
    if (!paragraph.length) return;
    const text=paragraph.join(' ');
    const voice=text.match(speaker);
    if (voice){
      const kind=(authorLabels.test(voice[1]))?'author':'voice';
      body.push('<p class="'+kind+'"><strong>'+escapeHtml(voice[0])+'</strong>'+inline(text.slice(voice[0].length))+'</p>');
    } else {
      const attr=(id==='preface-author' && text.startsWith(authorDefinitionStarts[edition.lang]))?' id="author-definition"':'';
      body.push('<p'+attr+'>'+inline(text)+'</p>');
    }
    paragraph=[];
  }
  for (let i=0;i<lines.length;i++){
    let line=lines[i].trim();
    if (!line){flush(); closeList(); continue;}
    const modelHeading=/^(?:Kimi-|GPT-).+уровень рассуждений\)$/.test(line);
    const endAuthorBlock=line===':::end-author';
    if (endAuthorBlock) assert(authorBlock,'Нет открытой реплики автора в '+edition.lang+'/'+id);
    if (authorBlock && (endAuthorBlock || modelHeading || speaker.test(line) || line.startsWith('●'))){
      flush();closeList();
      body.push('</div>');
      authorBlock=false;
    }
    if (endAuthorBlock) continue;
    // Метка автора без текста открывает всю реплику, включая списки и последующие абзацы.
    if (authorLabels.test(line) && line.match(speaker)?.[0]===line){
      flush();closeList();
      body.push('<div class="author"><strong>'+escapeHtml(line)+'</strong>');
      authorBlock=true;
      continue;
    }
    // В первом предисловии вертикальная черта цитаты пропущена только у первой строки.
    if ((id==='preface-ai') && line.startsWith('Этот текст не призывает') && lines[i+1]?.trim().startsWith('│')){
      line='│ '+line;
    }
    const figureMarker=technical && line.match(/^:::figure (\w+)$/);
    if (figureMarker){
      const index=figureSpecs.findIndex(([,,file])=>file===figureMarker[1]);
      assert(index>=0,'Неизвестная иллюстрация '+figureMarker[1]);
      flush();closeList();
      body.push(renderFigure(index,edition));
      continue;
    }
    const figure=(technical && edition.lang==='ru')?figureSpecs.findIndex(([section,prefix])=>(subsection===section) && line.startsWith(prefix)):-1;
    const markdown=line.match(/^(#{2,3}) (.+)$/);
    const numberedHeading=(id==='part-3') && /^\d+\. .+/.test(line) && !lines[i+1]?.trim() && /^Психолог:/.test(lines[i+2]?.trim() || '');
    const heading=markdown || modelHeading || /^(?:[IVX]+\. |[12] Вариант$)/.test(line) || numberedHeading;
    const item=line.match(listItem);
    if (heading){
      flush();closeList();
      const label=(markdown)?markdown[2]:line;
      const number=label.match(/^(\d+(?:\.\d+)*)\. /);
      if (technical) subsection=number?.[1] || '';
      const anchor=(technical && number)?'method-'+number[1].replaceAll('.','-'):id+'-section-'+(i+1);
      const level=(markdown && markdown[1]==='###')?4:3;
      if (technical && number && level===3) sections.push('<li><a href="#'+anchor+'">'+inline(label)+'</a></li>');
      body.push(`<h${level} id="${anchor}">${inline(label)}</h${level}>`);
    } else if (isTable(line)){
      flush();closeList();
      const rows=[line];
      while (i+1<lines.length && isTable(lines[i+1].trim())) rows.push(lines[++i].trim());
      body.push(renderTable(rows));
    } else if (isQuote(line)){
      flush();closeList();
      const quotes=[];
      let chunk=[];
      do {
        const content=line.slice(1).trim();
        if (!content || /^[«“]/.test(content)){
          if (chunk.length) quotes.push(chunk.join(' '));
          chunk=[];
        }
        if (content) chunk.push(content);
        if (!isQuote((lines[i+1] || '').trim())) break;
        line=lines[++i].trim();
      } while (i<lines.length);
      if (chunk.length) quotes.push(chunk.join(' '));
      body.push('<blockquote>'+quotes.map(q=>'<p>'+inline(q)+'</p>').join('')+'</blockquote>');
    } else if (line===':::verse'){
      flush();closeList();
      const end=lines.indexOf(':::',i+1);
      assert(end>i,'Не закрыт стихотворный фрагмент в '+edition.lang+'/'+id);
      body.push('<p class="verse">'+lines.slice(i+1,end).map(inline).join('<br>\n')+'</p>');
      i=end;
    } else if ((id==='preface-author') && (line.startsWith("Borders (") || line.startsWith('Границы ('))){
      flush();closeList();
      const verse=[line];
      while (lines[i+1]?.trim() && !lines[i+1].startsWith('«Borders»')) verse.push(lines[++i].trim());
      body.push('<p class="verse">'+verse.map(inline).join('<br>\n')+'</p>');
    } else if (isRule(line)){
      flush();closeList();body.push('<hr>');
    } else if (item){
      flush();
      const kind=(item[2])?'ol':'ul';
      if (list!==kind){closeList();list=kind;body.push('<'+kind+'>');}
      let text=item[3];
      const indent=lines[i].length-lines[i].trimStart().length;
      while (i+1<lines.length){
        const next=lines[i+1];
        if (!next.trim() || next.length-next.trimStart().length<=indent || listItem.test(next.trim()) || speaker.test(next.trim()) || isQuote(next.trim())) break;
        text+=' '+next.trim();
        i++;
      }
      const value=(item[2])?' value="'+Number(item[2])+'"':'';
      body.push('<li'+value+'>'+inline(text)+'</li>');
    } else {
      closeList();
      const previous=paragraph.at(-1) || '';
      const fresh=(!/^\s/.test(lines[i])) && /[.!?…:;»)]$/.test(previous) && (previous.match(speaker)?.[0]!==previous);
      if (speaker.test(line) || line.startsWith('●') || fresh || figure>=0) flush();
      paragraph.push(line);
    }
    if (figure>=0){
      flush();closeList();
      body.push(renderFigure(figure,edition));
    }
  }
  flush();closeList();
  if (authorBlock) body.push('</div>');
  const localNav=(sections.length)?'<nav class="method-nav" aria-label="'+escapeHtml(edition.technicalSections)+'"><ol>'+sections.join('')+'</ol></nav>':'';
  return `<section class="chapter" aria-labelledby="${id}"><h2 id="${id}">${escapeHtml(title)}</h2>\n${localNav}\n${body.join('\n')}\n<a class="back" href="#contents">${escapeHtml(edition.toContents)}</a></section>`;
}

function readTranslation(lang){
  const chapterDivider=/^# \[([a-z0-9-]+)\] (.+)\r?$/m;
  const [preamble,...sections]=read('frontend/scripts/book-translations/'+lang+'.md').split(chapterDivider);
  assert(!preamble.trim() && sections.length>0,'Проверить заголовки перевода '+lang);
  const translated=[];
  for (let i=0;i<sections.length;i+=3){
    const [id,title,body]=sections.slice(i,i+3);
    assert.equal(id,chapters[i/3]?.id,'Порядок разделов перевода '+lang);
    assert(body.trim(),'Пустой раздел перевода '+lang+'/'+id);
    translated.push({id,title,lines:body.trim().split(/\r?\n/)});
  }
  return translated;
}

const template=read('frontend/scripts/book-template.html');
const bookLicense='https://creativecommons.org/licenses/by/4.0/';
const publicDir=path.join(root,'frontend/public');
const books=editions.map(edition=>{
  const translated=(edition.lang==='ru')?chapters:readTranslation(edition.lang);
  const contents=translated.map(({id,title})=>'<li><a href="#'+id+'">'+escapeHtml(title)+'</a></li>').join('\n');
  const figureCountBefore=illustrations.size;
  const body=translated.map(chapter=>renderChapter(chapter,edition)).join('\n');
  const expectedFigures=translated.some(({id})=>id==='technical')?figureSpecs.length:0;
  assert.equal(illustrations.size-figureCountBefore,expectedFigures,'Проверить места вставки рисунков: '+edition.lang);
  return {edition,contents,body};
});

function renderBook({edition,contents,body},offline){
  const {lang,file}=edition;
  const name=edition.title+(lang==='zh'?'':' ')+edition.subtitle;
  const bookData={
    '@context':'https://schema.org',
    '@type':'Book',
    name,
    author:{'@type':'Person',name:edition.author,jobTitle:edition.job},
    license:bookLicense,
    inLanguage:lang,
    bookFormat:'https://schema.org/EBook',
    encodingFormat:'text/html',
    description:edition.bookDescription
  };
  const langLinks=editions.map(option=>{
    const current=(option.lang===lang)?' aria-current="page"':'';
    return `<a href="/${option.file}.html" lang="${option.lang}" hreflang="${option.lang}" aria-label="${option.label}"${current}>${option.short}</a>`;
  }).join('');
  const fields={
    ...edition,
    name,
    bookLicense,
    offlineClass:(offline)?' class="offline"':'',
    editionMeta:(offline)?'<meta name="robots" content="noindex">':`<link rel="canonical" href="/${file}.html">`,
    bookData:JSON.stringify(bookData,null,2).replaceAll('<','\\u003c'),
    languageSwitch:`<span class="book-languages online" role="group" aria-label="${escapeHtml(edition.languages)}">${langLinks}</span>`,
    downloadUrl:'/'+file+'-offline.html',
    progressNotice:(edition.progress)?'        <p class="translation-progress">'+escapeHtml(edition.progress)+'</p>':'',
    contentsHtml:contents,
    chaptersHtml:body
  };
  const markup=new Set(['offlineClass','editionMeta','bookData','languageSwitch','progressNotice','contentsHtml','chaptersHtml']);
  const html=template.replace(/\{\{(\w+)\}\}/g,(_,key)=>{
    assert(Object.hasOwn(fields,key),'Неизвестное поле шаблона '+key);
    return (markup.has(key))?fields[key]:escapeHtml(fields[key]);
  });
  if (!offline) return html;
  const embedSvg=(_,url)=>{
    const data=Buffer.from(illustrations.get(url)).toString('base64');
    return `src="data:image/svg+xml;base64,${data}"`;
  };
  return html.replace(/src="(\/illustrations\/[^"]+\.svg)"/g,embedSvg);
}

for (const [url,svg] of illustrations){
  const destination=path.join(publicDir,url.slice(1));
  fs.mkdirSync(path.dirname(destination),{recursive:true});
  fs.writeFileSync(destination,svg);
}
for (const book of books){
  const {file}=book.edition;
  fs.writeFileSync(path.join(publicDir,file+'.html'),renderBook(book,false));
  fs.writeFileSync(path.join(publicDir,file+'-offline.html'),renderBook(book,true));
}
