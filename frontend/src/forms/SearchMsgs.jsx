import { useRef,useState } from 'react';
import Loading from '../components/Loading';
import TableAPI from '../components/TableAPI';
import BootstrapInput from '../components/BootstrapInput';
import CheckboxC from '../components/CheckboxC';
import filterFactory, { textFilter,selectFilter } from 'react-bootstrap-table2-filter';
import paginationFactory from 'react-bootstrap-table2-paginator';
import Button from 'react-bootstrap/Button';
import Container from 'react-bootstrap/Container';
import Row from 'react-bootstrap/Row';
import Col from 'react-bootstrap/Col';
import {getAuth} from '../system.js';
import {tx,getLangTag} from '../i18n.js';

//Поиск по сообщениям (открывается из бокового меню контактов по Ctrl+F или кнопкой на панели контактов).
//Где искать - чаты из бокового меню (obj.rows), сообщения ищет chat.searchMsgs с динамической пагинацией.

//ограничения длины искомого текста (те же проверяет chat.searchMsgs)
const minTextLength=2,
      maxTextLength=200,
      //сколько символов длинного сообщения показывать в результатах (вокруг первого совпадения)
      maxSnippetLength=400;
//подписи - функции: язык выбирается на странице входа уже после загрузки модуля
const typeNames=()=>({1:tx('sm.typeContact'),2:tx('sm.typeGroup'),3:tx('sm.typeChannel')}),
      msgTypeNames=()=>({6:tx('sm.files'),7:tx('sm.mapMark')});
const sizePerPageList=[
  {text:'10',value:10},
  {text:'25',value:25},
  {text:'50',value:50},
  {text:'100',value:100}
];
//id поля ввода текста (Aside переводит в него фокус по повторному Ctrl+F)
export const searchMsgsInputId='search-msgs-text';
//последний искомый текст - подставляется при следующем открытии окна
let lastSearchText='';

//фрагмент длинного сообщения вокруг первого совпадения
const getSnippet=(txt,search)=>{
  if (txt.length<=maxSnippetLength) {
    return txt;
  }
  const idx=txt.toLowerCase().indexOf(search.toLowerCase()),
        before=Math.floor(maxSnippetLength/3);
  const start=(idx>before)?Math.min(idx-before,txt.length-maxSnippetLength):0,
        end=start+maxSnippetLength;
  return `${(start>0)?'…':''}${txt.substring(start,end)}${(end<txt.length)?'…':''}`;
}

//подсветка всех вхождений искомого текста (без учёта регистра)
const highlightText=(txt,search)=>{
  const txtLow=txt.toLowerCase(),
        searchLow=search.toLowerCase();
  //у редких символов при смене регистра меняется длина - индексы бы съехали, тогда без подсветки
  if ((searchLow.length===0) || (txtLow.length!==txt.length) || (searchLow.length!==search.length)) {
    return txt;
  }
  const res=[];
  let pos=0,
      idx=txtLow.indexOf(searchLow);
  while (idx>-1) {
    if (idx>pos) {
      res.push(txt.substring(pos,idx));
    }
    res.push(<mark key={idx}>{txt.substring(idx,idx+search.length)}</mark>);
    pos=idx+search.length;
    idx=txtLow.indexOf(searchLow,pos);
  }
  if (pos<txt.length) {
    res.push(txt.substring(pos));
  }
  return res;
}

//obj: {
//  rows - активные контакты/группы/каналы из бокового меню (chat_groups_status=1),
//  defaultGroupId - выбранный в боковом меню чат (по умолчанию ищем в нём) или undefined (ищем везде),
//  formatterContact(row) - отображение контакта/группы/канала как в боковом меню,
//  onOpenMsg(row) - клик по найденному сообщению,
//  refAlertPlus
//}
function SearchMsgs({obj}) {
  const refLoading=useRef(null),
        refInput=useRef(null),
        refEverywhere=useRef(null),
        refTableWhere=useRef(null),
        refTableMsgs=useRef(null),
        //текст выполненного поиска - для подсветки совпадений в результатах
        refSearchText=useRef(''),
        //объекты компонентов создаются один раз (TableAPI копирует настройки при создании)
        refObjs=useRef(null);
  const isEverywhereDefault=(obj.defaultGroupId===undefined);
  const [everywhere,setEverywhere]=useState(isEverywhereDefault);
  //undefined - поиска ещё не было, иначе число найденных сообщений
  const [totalFound,setTotalFound]=useState(undefined);

  //"Везде": отмечено - выбор отдельных чатов снимаем
  const applyEverywhere=(checked)=>{
    refEverywhere.current?.setState({checked});
    setEverywhere(checked);
    if (checked) {
      refTableWhere.current?.setState((prevState)=>({
        selectRow:undefined,
        selectRowProp:{...prevState.selectRowProp,selected:[]}
      }));
    }
  }

  const runSearch=()=>{
    const value=refInput.current?.state?.value,
          text=(typeof value==='string')?value.trim():'';
    if (text.length<minTextLength) {
      obj.refAlertPlus.current.handleShow(tx('sm.enterText',{n:minTextLength}));
      return;
    }
    let groupIds=null;
    if (refEverywhere.current?.state?.checked!==true) {
      const selected=refTableWhere.current?.state?.selectRowProp?.selected;
      groupIds=(Array.isArray(selected))?[...selected]:[];
      if (groupIds.length===0) {
        obj.refAlertPlus.current.handleShow(tx('sm.chooseWhere'));
        return;
      }
    }
    const thisT=refTableMsgs.current;
    if (!thisT) {
      return;
    }
    lastSearchText=text;
    refSearchText.current=text;
    thisT.props.obj.paramGroup.text=text;
    thisT.props.obj.paramGroup.groupIds=groupIds;
    //новый поиск - всегда с первой страницы
    thisT.getRowsByAPI(
      undefined,
      1,
      thisT.state.paginationOptions?.sizePerPage || sizePerPageList[0].value,
      {}
    );
  }

  if (refObjs.current===null) {
    const currUser=getAuth(),
          rowsById=new Map(obj.rows.map(el=>[el.chat_groups_id,el])),
          //на смартфонах поле не фокусируем - клавиатура сразу закрыла бы список чатов
          isTouch=window.matchMedia?.('(pointer: coarse)')?.matches===true;
    refObjs.current={
      input:{
        id:searchMsgsInputId,
        name:searchMsgsInputId,
        autoComplete:'off',
        label:tx('sm.msgText'),
        placeholder:tx('sm.placeholder'),
        maxlength:maxTextLength,
        bootstrapInputContainerStyle:{margin:'0.5rem 0 0'},
        onKeyDown:(event)=>{
          if (event.key==='Enter') {
            event.preventDefault();
            runSearch();
          }
        },
        componentDidMount:(thisB)=>{
          thisB.setState({value:lastSearchText},()=>{
            if (!isTouch) {
              setTimeout(()=>{
                thisB.inRef.current?.focus();
                thisB.inRef.current?.select();
              },0);
            }
          });
        }
      },
      everywhere:{
        id:'search-msgs-everywhere',
        label:tx('sm.everywhere'),
        defaultChecked:isEverywhereDefault,
        styleDivRoot:{marginBottom:'0.3rem'},
        onChange:(event)=>{
          applyEverywhere(event.target.checked);
        }
      },
      //где искать: чаты из бокового меню, фильтр по названию и типу
      where:{
        rows:obj.rows,
        tab_id:'search-msgs-where',
        tableContainerClass:'allWidth minPadding',
        bodyClasses:'body_row_dblclick',
        keyField:'chat_groups_id',
        columns:[
          {dataField:'fio',text:tx('sm.name'),
            filter:textFilter({
              delay:300,
              placeholder:tx('sm.nameFilter')
            }),
            formatter:(cell,row)=>obj.formatterContact(row)
          },
          //ширина - CSS-стилем: HTML-атрибут width понимает только px/%, "7rem" читался бы как 7px;
          //значения типа без переносов строки (в шапке перенос нужен - фильтр на второй строке)
          {dataField:'chat_groups_type',text:tx('sm.type'),
            headerStyle:{width:'7rem',minWidth:'7rem'},
            style:{whiteSpace:'nowrap'},
            filter:selectFilter({
              options:typeNames(),
              placeholder:tx('sm.all')
            }),
            formatter:(cell)=>typeNames()[cell] || ''
          }
        ],
        filterFactory,
        selectRowProp:{
          mode:'checkbox',
          clickToSelect:true,
          hideSelectAll:true,
          clickToEdit:false,
          classes:'checked',
          selected:(isEverywhereDefault)?[]:[obj.defaultGroupId],
          onSelect:(row,isSelect,rowIndex,e,thisV)=>{
            thisV.setState((prevState)=>{
              const prevSelected=(Array.isArray(prevState.selectRowProp.selected))?prevState.selectRowProp.selected:[];
              const selected=prevSelected.filter(el=>(el!==row.chat_groups_id));
              if (isSelect) {
                selected.push(row.chat_groups_id);
              }
              return {selectRowProp:{...prevState.selectRowProp,selected}};
            });
            //выбран конкретный чат - "Везде" снимаем
            if (isSelect) {
              applyEverywhere(false);
            }
          }
        },
        componentDidMount:()=>{
          //TableAPI прячет поля фильтров за кнопку поиска - здесь они нужны сразу
          const table=document.getElementById('search-msgs-where'),
                divTable=table?.closest('div.react-bootstrap-table');
          if (!divTable) {
            return;
          }
          divTable.querySelectorAll('th label.filter-label').forEach((el)=>{
            el.style.display='';
          });
          const ul=divTable.querySelector('ul.ul_cons.top-level');
          if (ul) {
            ul.hidden=true;
          }
          //выбранный по умолчанию чат прокручиваем в видимую часть списка
          const divScroll=divTable.closest('div.smg-where'),
                tr=table.querySelector('tbody tr.checked');
          if ((divScroll) && (tr)) {
            setTimeout(()=>{
              const delta=tr.getBoundingClientRect().top-divScroll.getBoundingClientRect().top;
              if (delta>divScroll.clientHeight-tr.offsetHeight) {
                divScroll.scrollTop+=delta-Math.floor(divScroll.clientHeight/2);
              }
            },0);
          }
        }
      },
      //найденные сообщения (динамическая пагинация, поиск запускает runSearch)
      msgs:{
        stateLoadObj:refLoading,
        tab_id:'search-msgs-result',
        tableContainerClass:'allWidth minPadding',
        bodyClasses:'body_row_dblclick',
        apiMethod:'chat.searchMsgs',
        //parParentID задан - при открытии окна таблица ничего не запрашивает
        parParentID:['text','groupIds'],
        paramGroup:{text:'',groupIds:null},
        keyField:'id',
        beforeGetAPI:(thisV,parForAPI)=>{
          return ((typeof parForAPI.text==='string') && (parForAPI.text.length>=minTextLength));
        },
        afterLoadRows:(thisV,res)=>{
          setTotalFound((typeof res?.totalSize==='number')?res.totalSize:0);
          //новая страница/новый поиск - список результатов с начала
          const divScroll=document.getElementById('search-msgs-result')?.closest('div.react-bootstrap-table');
          if (divScroll) {
            divScroll.scrollTop=0;
          }
        },
        columns:[
          {dataField:'txt',text:tx('sm.msgs'),
            formatter:(cell,row)=>{
              const chat=rowsById.get(row.chat_groups_id),
                    search=refSearchText.current,
                    txt=(typeof cell==='string')?cell:'',
                    date=new Date(row.insdate);
              const dateStr=(Number.isNaN(date.getTime()))?'':date.toLocaleString(getLangTag(),{
                dateStyle:'short',
                timeStyle:'short'
              });
              return <div className='smi' title={tx('sm.goToMsg')}>
                <div className='smi-header'>
                  <span className='smi-chat'>
                    {(chat)?chat.fio:tx('sm.noData')}
                    <span className='smi-type'>{typeNames()[row.chat_groups_type] || ''}</span>
                  </span>
                  <span className='smi-date'>{dateStr}</span>
                </div>
                <div className='smi-autor'>
                  {(row.autor_id===+currUser?.id)?tx('sm.you'):(row.autor_fio || tx('sm.unknown'))}
                  {(msgTypeNames()[row.type])?<span className='smi-kind'>{msgTypeNames()[row.type]}</span>:null}
                </div>
                <div className='smi-txt'>{highlightText(getSnippet(txt,search),search)}</div>
              </div>;
            }
          }
        ],
        remote:{
          filter:false,
          pagination:true,
          sort:false,
          cellEdit:false
        },
        paginationFactory,
        paginationOptions:{
          paginationSize:5,
          sizePerPageList
        },
        rowEvents:{
          onClick:(e,row)=>{
            obj.onOpenMsg(row);
          }
        }
      }
    };
  }

  return (
    <Container fluid className='search-msgs'>
      <style>{`
        /*всё окно компактнее остальных форм*/
        .search-msgs {
          font-size: 0.8rem;
        }
        .search-msgs > .row > [class*="col"] {
          padding-left: 0;
          padding-right: 0;
        }
        .search-msgs > .row > .smg-find-col {
          padding-left: 0.4rem;
        }
        @media (min-width: 992px) {
          .search-msgs > .row > .smg-where-col {
            padding-right: 0.4rem;
          }
          .search-msgs > .row > .smg-result-col {
            padding-left: 0.4rem;
          }
        }
        /*поле ввода и кнопка "Найти" - одной высоты*/
        .search-msgs div.bootstrapInputContainer label.labelBeforeBootstrapInput {
          top: -0.35rem;
          left: 0.6rem;
          font-size: 0.7rem;
        }
        .search-msgs div.bootstrapInputContainer input.form-control,
        .search-msgs .smg-find-btn {
          height: 2rem;
          font-size: 0.85rem;
        }
        .search-msgs div.bootstrapInputContainer input.form-control {
          padding: 0 0.5rem;
        }
        .search-msgs .smg-find-btn {
          display: inline-flex;
          align-items: center;
          padding: 0 0.75rem;
        }
        .search-msgs .smg-title {
          font-weight: 700;
          margin: 0.4rem 0 0.15rem;
        }
        .search-msgs .form-check-input {
          margin-top: 0.2rem;
        }
        /*список чатов и найденные сообщения - ограниченной высоты со своей прокруткой (шапка таблиц фиксирована в App.scss)*/
        .search-msgs .smg-where,
        .search-msgs .smg-result-col div.react-bootstrap-table {
          max-height: 55vh;
          overflow: auto;
          border: 1px solid #dee2e6;
          border-radius: 4px;
        }
        .search-msgs .smg-where {
          transition: opacity .2s;
        }
        /*ищем везде - выбор отдельных чатов не используется*/
        .search-msgs .smg-where.smg-where-off {
          opacity: .55;
        }
        .search-msgs div.react-bootstrap-table table {
          margin-bottom: 0;
        }
        .search-msgs div.react-bootstrap-table table.minPadding td,
        .search-msgs div.react-bootstrap-table table.minPadding th {
          padding: 0.2rem 0.3rem;
        }
        /*фильтры в шапке списка чатов: 1 строка - название колонки, 2 строка - фильтр во всю ширину колонки*/
        .search-msgs div.react-bootstrap-table th label.filter-label {
          display: block;
          margin: 0.1rem 0 0;
        }
        .search-msgs th .form-control {
          height: 1.6rem;
          padding: 0 0.3rem;
          font-size: inherit;
        }
        /*аватары контактов/групп меньше, чем в боковом меню*/
        .search-msgs div.chatControls div.userIco,
        .search-msgs div.chatControls div.userPhoto {
          width: 24px;
          height: 24px;
        }
        .search-msgs div.chatControls div.userIco img {
          max-width: 24px;
          max-height: 24px;
        }
        /*пагинация*/
        .search-msgs div.row.react-bootstrap-table-pagination {
          margin-top: 0.3rem;
        }
        .search-msgs .react-bootstrap-table-pagination .pagination {
          margin-bottom: 0;
        }
        .search-msgs .react-bootstrap-table-pagination .page-link,
        .search-msgs .react-bootstrap-table-pagination .btn {
          padding: 0.15rem 0.45rem;
          font-size: inherit;
          line-height: 1.4;
        }
        .search-msgs .react-bootstrap-table-pagination .dropdown-menu {
          font-size: inherit;
        }
        .search-msgs .smi-header {
          display: flex;
          justify-content: space-between;
          gap: 0.5rem;
          font-weight: 700;
        }
        .search-msgs .smi-type,
        .search-msgs .smi-date,
        .search-msgs .smi-kind {
          font-weight: 400;
          font-size: 0.85em;
          color: #6c757d;
        }
        .search-msgs .smi-type,
        .search-msgs .smi-kind {
          margin-left: 0.4rem;
        }
        .search-msgs .smi-date {
          white-space: nowrap;
        }
        .search-msgs .smi-autor {
          font-size: 0.9em;
          color: #0b5ed7;
        }
        .search-msgs .smi-kind {
          font-style: italic;
        }
        .search-msgs .smi-txt {
          white-space: pre-wrap;
          word-break: break-word;
        }
        .search-msgs .smi-txt mark {
          padding: 0 1px;
          background: #ffe066;
        }
        /*смартфоны/планшеты: колонки друг под другом - оба списка ниже, чтобы окно помещалось на экран*/
        @media (max-width: 991.98px) {
          .search-msgs .smg-where {
            max-height: 22vh;
          }
          .search-msgs .smg-result-col div.react-bootstrap-table {
            max-height: 38vh;
          }
        }
        /*сенсорные экраны: шрифт полей не меньше 16px - иначе iOS увеличивает страницу при фокусе*/
        @media (pointer: coarse) {
          .search-msgs div.bootstrapInputContainer input.form-control,
          .search-msgs th .form-control {
            font-size: 16px;
          }
        }
        /*шапка и подвал окна (класс окна задаёт Aside)*/
        .search-msgs-modal .modal-header {
          padding: 0.4rem 0.75rem;
        }
        .search-msgs-modal .modal-header .close {
          padding: 0.4rem 0.75rem;
          margin: -0.4rem -0.75rem -0.4rem auto;
        }
        .search-msgs-modal .modal-title {
          font-size: 1.05rem;
        }
        .search-msgs-modal .modal-footer {
          padding: 0.2rem 0.5rem;
        }
        .search-msgs-modal .modal-footer .btn {
          padding: 0.2rem 0.6rem;
          font-size: 0.85rem;
        }
      `}</style>
      <Loading ref={refLoading}/>
      <Row className='align-items-end'>
        <Col>
          <BootstrapInput ref={refInput} obj={refObjs.current.input}/>
        </Col>
        <Col xs='auto' className='smg-find-col'>
          <Button size='sm' className='smg-find-btn' onClick={runSearch}>{tx('sm.find')}</Button>
        </Col>
      </Row>
      <Row>
        <Col lg={4} className='smg-where-col'>
          <div className='smg-title'>{tx('sm.where')}</div>
          <CheckboxC ref={refEverywhere} obj={refObjs.current.everywhere}/>
          <div className={`smg-where${(everywhere)?' smg-where-off':''}`}>
            <TableAPI ref={refTableWhere} obj={refObjs.current.where}/>
          </div>
        </Col>
        <Col lg={8} className='smg-result-col'>
          <div className='smg-title'>
            {(totalFound===undefined)?
              tx('sm.hint')
              :(totalFound===0)?
                tx('sm.nothing')
                :tx('sm.found',{n:totalFound})
            }
          </div>
          <TableAPI ref={refTableMsgs} obj={refObjs.current.msgs}/>
        </Col>
      </Row>
    </Container>
  );
}

export default SearchMsgs;
