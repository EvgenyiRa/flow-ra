import { useState,useRef,useEffect,createRef,forwardRef,useImperativeHandle } from 'react';

import Loading from '../../components/Loading';
import AlertPlus from '../../components/AlertPlus';
import ConfirmPlus from '../../components/ConfirmPlus';
import WinModal from '../../components/WinModal';
import TableOLAP from '../../components/TableOLAP';
import MultiselectSQL from '../../components/MultiselectAPI';
import BootstrapInput from '../../components/BootstrapInput';
import BootstrapCheckbox from '../../components/BootstrapCheckbox';
import MultiselectBoot from '../../components/MultiselectBoot';
import Captcha from '../../components/Captcha';
import DivText from '../../components/DivText';
import RadioGroupC from '../../components/RadioGroupC';
import Container from 'react-bootstrap/Container';
import Row from 'react-bootstrap/Row';
import Col from 'react-bootstrap/Col';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import InputGroup from 'react-bootstrap/InputGroup';

import {api} from '../../ws.js';
import {genPwd,getPatternForLKK,getAuth,getDataServer,downloadByUrl} from '../../system.js';
import {tx,txs,getLang} from '../../i18n.js';
import {getLangRules} from '../../langRules.js';

//подписи выгрузки переписки (CSV и имя файла) на языке интерфейса - проверяет l2 (forApi/exportLabels.js)
const exportLabels=()=>{
  const map=(prefix,ids)=>Object.fromEntries(ids.map(id=>[id,tx(`${prefix}.${id}`)]));
  return {
    ...map('export',['file','user','group','channel','allUsers','allGroups','allChannels','all','from','to']),
    cols:['id','date','chatType','chatId','chat','autorId','autorLogin','autorFio','msgType','text','changed','state','link','linkId'].map(id=>tx(`export.col.${id}`)),
    chatTypes:map('export.chatType',[1,2,3]),
    msgTypes:map('export.msgType',[1,2,3,6,7,8,9,10,11,12]),
    stages:map('export.stage',[2,3,4,5]),
    parentTypes:map('export.parentType',[1,2])
  };
}

import $ from 'jquery';

//import {getHashPwd} from '../../system.js';

function Users() {
  //хук для отслеживания изменения параметров компонетов (для упрощения взаимодействия компонентов)
  let [paramGroupV, setParamGroupV] = useState({rights:[]});
  //хук-ссылки на элементы для удобной работы с ними
  const refAlertPlus=useRef(),
        refConfirmPlus=useRef(),
        refLoading=useRef(),
        refWinModal=useRef(),
        refModalForm=useRef(),
        refSelectRight=useRef(),
        refTableOLAP=useRef(),
        refInputRightName=useRef(),
        refInputRightSysName=useRef(),
        refSearchFio=useRef(),
        refSearchLogin=useRef(),
        refSearchEmail=useRef(),
        //применённые условия поиска (по кнопке "Найти"), уходят в каждый запрос таблицы
        refSearch=useRef({fio:'',login:'',email:''});

  //поиск пользователей: таблица заново с первой страницы (временная таблица на сервере пересоздаётся с новыми условиями)
  const runSearch=()=>{
    const getVal=(ref)=>((typeof ref.current?.state?.value==='string')?ref.current.state.value.trim():'');
    refSearch.current={
      fio:getVal(refSearchFio),
      login:getVal(refSearchLogin),
      email:getVal(refSearchEmail)
    };
    refTableOLAP.current.getDataAPI('preDelete');
  }

  //поле поиска: Enter = "Найти"
  const getSearchInputObj=(id,label,placeholder)=>({
    id,
    label,
    placeholder,
    autoComplete:'off',
    maxlength:100,
    onKeyDown:(event)=>{
      if (event.key==='Enter') {
        event.preventDefault();
        runSearch();
      }
    }
  });

  //после изменения данных: перезагрузка с сохранением загруженных строк и прокрутки
  const reloadTable=()=>{
    refTableOLAP.current.getDataAPI('preDelete',{keepPos:true});
  }

  //пользователь выбранной строки таблицы (окна выгрузки переписки и отключения аудио/видео чата) | null
  const getSelectedUser=()=>{
    const tr=refTableOLAP.current?.state?.selectRow?.[0];
    if (!tr) {
      return null;
    }
    const id=+$(tr).find('td#FIO input.userId').val();
    if ((!Number.isInteger(id)) || (id<=0)) {
      return null;
    }
    return {
      id,
      fio:$(tr).find('td#FIO').text().trim(),
      login:$(tr).find('td#LOGIN').text().trim()
    };
  }

  //окно с формой (выгрузка, отключение аудио/видео чата): кнопка действия runLabel (id runId) - в подвале окна рядом
  //с "Закрыть" и вызывает ref.run() формы; пока идёт запрос - недоступна (во время действия - runningLabel)
  const openFormModal=(header,runLabel,runningLabel,runId,renderForm)=>{
    refWinModal.current.setState({
      modalShow:true,
      size:'md',
      header,
      nextButtonDisplay:'block',
      nextButtonLabel:runLabel,
      nextButtonId:runId,
      handleButtonNext:()=>refModalForm.current?.run(),
      body:renderForm({
        selectedUser:getSelectedUser(),
        onBusy:(busy,isRun)=>{
          refWinModal.current.setState({nextButtonDisabled:busy,nextButtonLabel:((busy) && (isRun))?runningLabel:runLabel});
        }
      })
    });
  }

  //окно выгрузки переписки: пользователь - выбранная строка таблицы (если есть)
  const openExportMsgs=()=>{
    openFormModal(tx('adm.exportTitle'),tx('adm.exportRun'),tx('adm.exportPreparing'),'exportMsgsRun',(props)=>
      <ExportMsgsForm
        ref={refModalForm}
        {...props}
        onDone={(res)=>{
          refWinModal.current.setDefState();
          refAlertPlus.current.handleShow(tx('adm.exportStarted',{name:res.fileName}));
        }}
      />
    );
  }

  //окно отключения аудио/видео чата (запрет действует сразу, в том числе для идущих звонков)
  const openCallBan=()=>{
    openFormModal(tx('adm.callBanTitle'),tx('adm.callBanRun'),tx('adm.callBanRunning'),'callBanRun',(props)=>
      <CallBanForm
        ref={refModalForm}
        {...props}
        onDone={(res)=>{
          refWinModal.current.setDefState();
          const parts=[tx('adm.callBanDone',{what:callBanTitle(res.ban)})];
          if (res.exists===true) {
            parts.push(tx('adm.callBanExists'));
          }
          if (res.ended>0) {
            parts.push(tx('adm.callsEnded',{n:res.ended}));
          }
          if (res.kicked>0) {
            parts.push(tx('adm.callsKicked',{n:res.kicked}));
          }
          refAlertPlus.current.handleShow(parts.join('; '));
        }}
      />
    );
  }

  //включение аудио/видео чата: снимаются все запреты, выданные "Отключить аудио/видео чат"
  const enableCalls=()=>{
    refConfirmPlus.current.handleShow(tx('adm.enableConfirm'),async (ok)=>{
      if (ok!==true) {
        return;
      }
      let res;
      try {
        res=await api.webRtc({type:'callBansClear'});
      } catch (err) {
        res={err:err?.message};
      }
      if (res?.ok===true) {
        refAlertPlus.current?.handleShow((res.count>0)?tx('adm.enabledN',{n:res.count}):tx('adm.enabledNone'));
      }
      else {
        refAlertPlus.current?.handleShow((typeof res?.err==='string')?res.err:tx('adm.enableFailed'));
      }
    });
  }

   //объект для выпадающего списка с данными из БД
   const selectRightObj={
    stateLoadObj:refLoading,
    label:tx('adm.rights'),
    apiMethod:'forms.admin.users.selectRights',
    paramGroup:paramGroupV,
    setParamGroup:setParamGroupV,
    //наименование параметра для зависимых(дочерних) элементов
    parChealdID:"rights",
    multiple:true
  };  

  //получение объекта модального окна для работы с правами (добавление,редактирование)
  const getWinModalRight=(type,td) => {
    const handleButtonNextL=async () => {
      let data={};
      data.exec_params_in={};
      data.exec_params_in['rightName']=refInputRightName.current.state.value;
      data.exec_params_in['rightSysName']=refInputRightSysName.current.state.value;
      let prErr=false;
      if ((!!!refInputRightName.current.state.value) || (!!!refInputRightSysName.current.state.value)) {
        prErr=true;
        if (!!!refInputRightName.current.state.value) {
          refInputRightName.current.setState({isInvalid:true,invalidText:tx('input.required')});
        }
        if (!!!refInputRightSysName.current.state.value) {
          refInputRightSysName.current.setState({isInvalid:true,invalidText:tx('input.required')});
        }
      }
      if (!prErr) {
        //проверяем существование права с введенными наименованиями
        const right_id=(type==='edit')?parseInt($(td).find('input.right_id').val()):undefined,
              response1=await api.forms.admin.users.getCountRight(type,data.exec_params_in['rightSysName'],(isNaN(right_id))?null:right_id);
        if (type==='edit') {
          data.exec_params_in['right_id']=right_id;
        }
        if (response1[0].COUNT>0) {
            refInputRightSysName.current.setState({isInvalid:true,invalidText:tx('adm.exists')});
        }
        else if (!prErr) {
          if (type==='add') {
            refLoading.current.handleShow();
            api.forms.admin.users.setRight(type,data).then((response0)=>{
              if (typeof response0['right_id']==='number') {
                const newRights=[...refSelectRight.current.state.options,{label:data.exec_params_in['rightName'],value:response0['right_id']}];
                refSelectRight.current.setState({options:newRights});
                reloadTable();
                refWinModal.current.setDefState();
              }
              else {
                refAlertPlus.current.handleShow(tx('adm.rightAddError'));
                console.log('err api.forms.admin.users.setRight',response0);  
              }
              refLoading.current.handleHide();
            });
          }
          else if (type==='edit') {
            refLoading.current.handleShow();
            api.forms.admin.users.setRight(type,data).then((response0)=>{
              if ((response0.hasOwnProperty('res')) && (response0.res==='ok')) {
                const newRights=[...refSelectRight.current.state.options];
                for (var i = 0; i < newRights.length; i++) {
                  if (+newRights[i].value===data.exec_params_in['right_id']) {
                    newRights[i].label=data.exec_params_in['rightName'];
                    refSelectRight.current.setState({options:newRights});
                    break;
                  }
                }
                reloadTable();
                refWinModal.current.setDefState();
              }
              else {
                refAlertPlus.current.handleShow(tx('adm.rightEditError'));
                console.log('err api.forms.admin.users.setRight',response0);
              }              
              refLoading.current.handleHide();
            });                          
          }
        }
      }
    }
    return {
        modalShow:true,
        header:(type==='add')?tx('adm.rightAdd'):tx('adm.rightEdit'),
        nextButtonLabel:(type==='add')?tx('common.add'):tx('common.change'),
        handleButtonNext:handleButtonNextL,
        body:<Container fluid>
                <Row>
                  <Col>
                    <BootstrapInput
                      ref={refInputRightName}
                      obj={{
                        label:tx('olap.colRight'),
                        id:"rightName",
                        required:true,                      
                        checkText:true,
                        defaultValue:(type==='edit')?$(td).text():null
                      }}
                    />
                  </Col>
                </Row>
                <Row style={{marginTop:'1rem'}}>
                  <Col>
                    <BootstrapInput
                      ref={refInputRightSysName}
                      obj={{
                        label:tx('adm.rightSysname'),
                        id:"rightSysName",
                        required:true,                      
                        checkText:true,
                        defaultValue:(type==='add')?'':$(td).find('input.right_sysname').val()
                      }}
                    />
                  </Col>
                </Row>
              </Container>
    }
  }

  const primiseUserSave=async (data,inputsAllBuild)=>{
    const type=data.typeAction;
    let response1=await api.forms.admin.users.getCountLogin(
      type,
      data.login,
      (type==='add')?null:data.user_id
    );
    if ((Array.isArray(response1)) && (response1[0].COUNT>0)) {
      inputsAllBuild.i.login.r.current.setState({isInvalid:true,invalidText:tx('adm.exists')});
    }
    response1=await api.forms.admin.users.getCountEmail(
      type,
      data.email,
      (type==='add')?null:data.user_id
    );
    if ((Array.isArray(response1)) && (response1[0].COUNT>0)) {
      inputsAllBuild.i.email.r.current.setState({isInvalid:true,invalidText:tx('adm.exists')});
    }
    else {
      refLoading.current.handleShow();
      api.forms.admin.users.setUser(data).then((response0)=>{
        let errTxt=(type==='add')?tx('adm.userAddError'):tx('adm.userEditError'),
            prErr=true;
        if (type==='add') {
          if (typeof response0['user_id']==='number') {
            prErr=false;
            reloadTable();
            refWinModal.current.setDefState();
          }
        }
        else {
          if ((response0.hasOwnProperty('res')) && (response0.res==='ok')) {
            prErr=false;
            reloadTable();
            refWinModal.current.setDefState();
          }
        }
        if (prErr) {
          if (typeof response0?.err==='string') {
            errTxt=response0.err;
          }  
          refAlertPlus.current.handleShow(errTxt);
          console.log('err api.forms.admin.users.setUser',response0);
        }  
        refLoading.current.handleHide();
      });
    }
  }

  const tableOLAPObj={
    id:'tabUsers',
    stateLoadObj:refLoading,
    paramGroup:paramGroupV,
    parParentID:['rights'],
    apiMethod:'forms.admin.users.getTableOLAP',
    //постраничная подгрузка при прокрутке: строк (пользователей) на странице
    pageSize:50,
    beforeLoadData:(thisV,dataIn)=>{
      dataIn.params_val={...dataIn.params_val,...refSearch.current};
    },
    componentDidMount:(thisV)=> {
      if ((!!!thisV.state.tabname) & (!thisV.state.prRun)) {
        //костыль, хз почему 2 раза иногда срабатывает
        thisV.getDataAPI();
      }
    },
    //отображение действия построения графика (по-умолчанию false)
    graf:true,
    //действия панели таблицы
    addRow:(thisV) => {
      userCard(
        refWinModal,
        refAlertPlus,
        {},          
        'add',
        primiseUserSave,
        false
      );
    },
    editRow:(thisV) => {
      if (thisV.state.selectRow.length===0) {
        refAlertPlus.current.setState({show:true,text:tx('adm.selectUserRow')});
      }
      else {
        userCard(
          refWinModal,
          refAlertPlus,
          thisV.state.selectRow[0],          
          'edit',
          primiseUserSave,
          false
        );
      }
    },
    deleteRow:(thisV) => {
      if (thisV.state.selectRow.length===0) {
          refAlertPlus.current.setState({show:true,text:tx('adm.selectUserRow')});
      }
      else {
          refConfirmPlus.current.setState({
            show:true,
            text:tx('adm.userDelConfirm',{fio:$(thisV.state.selectRow[0]).find('td#FIO').text().trim()}),
            callback:(res) => {
                if (res) {
                  const user_id=parseInt($(thisV.state.selectRow[0]).find('td#FIO input').val());
                  if (!isNaN(user_id)) {
                    api.forms.admin.users.delUser(user_id).then((response0)=> {
                      if ((typeof response0['res']==='string') && (response0['res']==='ok')) {
                        reloadTable();
                      }
                      else {
                        refAlertPlus.current.handleShow(tx('adm.userDelError'));
                        console.log('err api.forms.admin.users.delUser',response0);  
                      }
                    });
                  }
                }
            }
          });
      }
    },
    dopAction:[
      {id:'add_right',label:tx('adm.rightAddBtn'),
      callback:(thisV) => {
        refWinModal.current.setState(getWinModalRight('add'));
      }},
      {id:'edit_right',label:tx('adm.rightEditBtn'),
      callback:(thisV) => {
        if (thisV.state.selectTd.length===0) {
            refAlertPlus.current.setState({show:true,text:tx('adm.selectRightCell')});
        }
        else {
            refWinModal.current.setState(getWinModalRight('edit',thisV.state.selectTd[0]));
        }
      }},
      {id:'delete_right',label:tx('adm.rightDelBtn'),
        callback:(thisV) => {
          if (thisV.state.selectTd.length===0) {
            refAlertPlus.current.setState({show:true,text:tx('adm.selectRightCell')});
          }
          else {
            refConfirmPlus.current.setState({
              show:true,
              text:tx('adm.rightDelConfirm',{name:$(thisV.state.selectTd[0]).text()}),
              callback:(res) => {
                  if (res) {
                    let right_id=+$(thisV.state.selectTd[0]).find('input.right_id').val();
                    if (!!right_id) {
                      refLoading.current.handleShow();
                      api.forms.admin.users.delRight(right_id).then((response0)=>{
                        if ((response0.hasOwnProperty('res')) && (response0.res==='ok')) {
                          refAlertPlus.current.setState({show:true,text:tx('adm.rightDeleted')});
                          reloadTable();
                          let newRights=[...refSelectRight.current.state.options];
                          newRights=newRights.filter((x) => {
                            if (x.value!==right_id) {
                              return true;
                            }
                            else {
                              return false;
                            }
                          });
                          refSelectRight.current.setState({options:newRights});
                        }
                        else {
                          refAlertPlus.current.handleShow(tx('adm.rightDelError'));
                          console.log('err api.forms.admin.users.delRight',response0);  
                        }
                        refLoading.current.handleHide();
                      });
                    }
                  }
              }
            });
          }
      }},
    ],
    //любые события внутри таблицы
    freeAction:[
      {event:'change',element:'input.usr_right_value',
        function:(event,element,thisV) => {
          let tek_td=$(element).closest('td'),
              user_id=$(tek_td).closest('tr').find('td#FIO input').val(),
              tableL=$(tek_td).closest('table'),
              tek_td_offset_left=$(tek_td).offset().left,
              right_id;
          //высчитываем ячейку точно над текущей кликнутой, по индексу нельзя из-за наличия colspan
          $(tableL).find('tr.tr_pok[id="RIGHTS_NAME"] td.td_pok').each(function(i,elem) {
            if ($(elem).offset().left===tek_td_offset_left) {
              right_id=$(elem).find('input.right_id').val();
              return false;
            }
          });
          if ((!!user_id) & (!!right_id)) {
              api.forms.admin.users.setRightChange(
                $(element).prop('checked'),
                +user_id,
                +right_id
              ).then((response)=>{
                if ((!response.hasOwnProperty('res')) || (response.res!=='ok')) {
                  console.log(response);
                }
                //refTableAPIRights.current.getDataAPI();
              });
          }
        }
      },
      {event:'click',element:'td.td_pok[id="RIGHTS_NAME"]',
        function:(event,element,thisV) => {
          thisV.state.selectTd=[element];
          $(element).siblings().filter('.checked').removeClass('checked');
          $(element).addClass('checked');
        }
      }
    ],
    rowEvents: {
      onClick: (event,tr, thisV) => {
        if ($(tr).is('.tr_tab')) {
          refTableOLAP.current.state.selectRow=[tr];
          $(tr).siblings().filter('.checked').removeClass('checked');
          $(tr).addClass('checked');
        }
      }
    },
  };  

  return (
    <div className="App">
      <Loading ref={refLoading} />
      <AlertPlus ref={refAlertPlus}/>
      <ConfirmPlus ref={refConfirmPlus}/>
      <Container fluid>
        <Row className="align-items-end">
          <Col xs={12} md={4} lg={3}>
            <BootstrapInput ref={refSearchFio} obj={getSearchInputObj('searchUserFio',tx('olap.colFio'),tx('adm.partFio'))}/>
          </Col>
          <Col xs={12} md={4} lg={3}>
            <BootstrapInput ref={refSearchLogin} obj={getSearchInputObj('searchUserLogin',tx('olap.colLogin'),tx('adm.partLogin'))}/>
          </Col>
          <Col xs={12} md={4} lg={3}>
            <BootstrapInput ref={refSearchEmail} obj={getSearchInputObj('searchUserEmail','Email',tx('adm.partEmail'))}/>
          </Col>
          <Col xs="auto">
            <Button
              variant="primary"
              style={{height:'3.5rem',marginTop:'0.7rem',padding:'0 1.5rem'}}
              onClick={runSearch}
            >
              {tx('sm.find')}
            </Button>
          </Col>
          <Col xs="auto">
            <Button
              variant="primary"
              style={{height:'3.5rem',marginTop:'0.7rem'}}
              title={tx('adm.exportBtnTitle')}
              onClick={openExportMsgs}
            >
              {tx('adm.exportBtn')}
            </Button>
          </Col>
          <Col xs="auto">
            <Button
              variant="danger"
              style={{height:'3.5rem',marginTop:'0.7rem'}}
              title={tx('adm.callBanBtnTitle')}
              onClick={openCallBan}
            >
              {tx('adm.callBanBtn')}
            </Button>
          </Col>
          <Col xs="auto">
            <Button
              variant="success"
              style={{height:'3.5rem',marginTop:'0.7rem'}}
              title={tx('adm.enableBtnTitle')}
              onClick={enableCalls}
            >
              {tx('adm.enableBtn')}
            </Button>
          </Col>
        </Row>
        <Row>
          <Col>
            <MultiselectSQL ref={refSelectRight} obj={ selectRightObj }/>
          </Col>
        </Row>
        <Row style={{marginTop:'1rem'}}>
          <Col>
            <TableOLAP ref={refTableOLAP} obj={tableOLAPObj}/>
            <WinModal ref={refWinModal}/>
          </Col>
        </Row>

      </Container>
    </div>
  );
}

//вызов метода l2 через api (метода нет - старая сессия до перезапуска l2: нужно обновить страницу)
const callAdminApi=async (name,...args)=>{
  const fn=api.forms?.admin?.users?.[name];
  if (typeof fn!=='function') {
    return {err:tx('adm.reloadPage')};
  }
  return fn(...args);
}

//состояние "занято" формы окна (openFormModal): поля формы и кнопка в подвале; onBusy вызывается, только пока форма открыта
//(после закрытия окна - refUnmounted); isRun - идёт само действие (надпись кнопки), а не поиск группы
const useModalFormBusy=(onBusy)=>{
  const [busy,setBusyState]=useState(false),
        refUnmounted=useRef(false);
  useEffect(()=>{
    return ()=>{
      refUnmounted.current=true;
    };
  },[]);
  const setBusy=(value,isRun)=>{
    setBusyState(value);
    if (typeof onBusy==='function') {
      onBusy(value,(isRun===true));
    }
  }
  return [busy,setBusy,refUnmounted];
}

//вариант "Пользователь" - выбранная строка таблицы
const userScope=(selectedUser)=>({
  value:'user',
  label:(!!selectedUser)?tx('adm.scopeUser',{fio:selectedUser.fio,login:selectedUser.login}):tx('adm.scopeUserNone'),
  disabled:(!selectedUser)
});

//параметры для l2/l1 по выбору: {scope,id?} | null (группа/канал не выбраны)
const getScopeParams=(scope,selectedUser,chatId)=>{
  if (scope==='user') {
    return {scope,id:selectedUser?.id};
  }
  if (scope==='group') {
    return (chatId===null)?null:{scope,id:chatId};
  }
  return {scope};
}

//выбор "кому/что": варианты scopes и, для "Группа или канал", поиск по части названия (l2 findChats) и список найденных.
//id полей - с префиксом idPrefix: <idPrefix>Scope_<вариант>, <idPrefix>ChatText, <idPrefix>Chat_<id группы>
function ScopeChooser({idPrefix,label,scopes,scope,setScope,chatId,setChatId,busy,setBusy,setErr,refUnmounted}) {
  const [chatText,setChatText]=useState(''),
        //найденные группы/каналы: null - поиска ещё не было
        [chats,setChats]=useState(null);

  const findChats=async ()=>{
    if (busy) {
      return;
    }
    setErr('');
    setBusy(true);
    const res=await callAdminApi('findChats',chatText);
    if (refUnmounted.current) {
      return;
    }
    setBusy(false);
    if (Array.isArray(res?.rows)) {
      setChats(res.rows);
      setChatId((res.rows.length===1)?res.rows[0].id:null);
    }
    else {
      setErr((typeof res?.err==='string')?res.err:tx('srv.searchError'));
    }
  }

  return (
    <>
      <Form.Group>
        <Form.Label style={{fontWeight:600}}>{label}</Form.Label>
        {scopes.map(el=>
          <Form.Check
            key={el.value}
            type="radio"
            id={`${idPrefix}Scope_${el.value}`}
            name={`${idPrefix}Scope`}
            label={el.label}
            checked={scope===el.value}
            disabled={(el.disabled===true) || (busy)}
            onChange={()=>{
              setScope(el.value);
              setErr('');
            }}
          />
        )}
      </Form.Group>
      {(scope==='group')?
        <Form.Group className={`${idPrefix}Chats`}>
          <InputGroup>
            <Form.Control
              id={`${idPrefix}ChatText`}
              placeholder={tx('adm.partGroup')}
              maxLength={100}
              value={chatText}
              disabled={busy}
              onChange={(event)=>setChatText(event.target.value)}
              onKeyDown={(event)=>{
                if (event.key==='Enter') {
                  event.preventDefault();
                  findChats();
                }
              }}
            />
            <InputGroup.Append>
              <Button variant="outline-secondary" disabled={busy} onClick={findChats}>{tx('sm.find')}</Button>
            </InputGroup.Append>
          </InputGroup>
          {(Array.isArray(chats))?
            ((chats.length===0)?
              <div className="text-muted" style={{marginTop:'0.4rem'}}>{tx('sm.nothing')}</div>
              :<div style={{maxHeight:'12rem',overflowY:'auto',marginTop:'0.4rem'}}>
                {chats.map(el=>
                  <Form.Check
                    key={el.id}
                    type="radio"
                    id={`${idPrefix}Chat_${el.id}`}
                    name={`${idPrefix}Chat`}
                    label={tx('adm.chatItem',{kind:(el.type===3)?'channel':'group',name:el.name,deleted:(el.status===3)?'yes':'no'})}
                    checked={chatId===el.id}
                    disabled={busy}
                    onChange={()=>setChatId(el.id)}
                  />
                )}
              </div>)
            :null
          }
        </Form.Group>
        :null
      }
    </>
  );
}

//Выгрузка переписки в CSV: что выгрузить и период. l2 forms.admin.users.exportMsgs готовит поток и возвращает разовый ключ,
//файл скачивается браузером по ссылке /export/get (процесс export l1; сразу на диск, со сжатием при передаче).
//Кнопка "Выгрузить" - в подвале WinModal: она вызывает ref.run(), состояние запроса передаётся в onBusy(busy,isRun)
const ExportMsgsForm=forwardRef(function ExportMsgsForm({selectedUser,onDone,onBusy},ref) {
  const [scope,setScope]=useState((!!selectedUser)?'user':'allUsers'),
        [dateFrom,setDateFrom]=useState(''),
        [dateTo,setDateTo]=useState(''),
        [chatId,setChatId]=useState(null),
        [err,setErr]=useState('');
  const [busy,setBusy,refUnmounted]=useModalFormBusy(onBusy);

  const scopes=[
    userScope(selectedUser),
    {value:'allUsers',label:tx('adm.scopeAllUsers')},
    {value:'allGroups',label:tx('adm.scopeAllGroups')},
    {value:'allChannels',label:tx('adm.scopeAllChannels')},
    {value:'group',label:tx('adm.scopeGroup')},
    {value:'all',label:tx('adm.scopeAll')}
  ];

  const run=async ()=>{
    if (busy) {
      return;
    }
    const scopeParams=getScopeParams(scope,selectedUser,chatId);
    if (scopeParams===null) {
      setErr(tx('adm.findGroup'));
      return;
    }
    if ((dateFrom!=='') && (dateTo!=='') && (dateFrom>dateTo)) {
      setErr(tx('srv.exportDateOrder'));
      return;
    }
    setErr('');
    setBusy(true,true);
    //подписи CSV и имени файла - на языке интерфейса (l2 forApi/exportLabels.js)
    const res=await callAdminApi('exportMsgs',{...scopeParams,dateFrom,dateTo,labels:exportLabels()});
    if (refUnmounted.current) {
      return;
    }
    if (typeof res?.fileKey!=='string') {
      setBusy(false);
      setErr((typeof res?.err==='string')?res.err:tx('adm.exportFailed'));
      return;
    }
    const url=`${getDataServer()}/export/get?key=${encodeURIComponent(res.fileKey)}`;
    //проверка без расхода ссылки: отвечает процесс export l1, а не приложение (прокси без /export/get отдал бы
    //вместо CSV страницу, и браузер сохранил бы её как пустой файл)
    let ready=false;
    try {
      const probe=await fetch(url,{method:'HEAD',cache:'no-store',credentials:'same-origin'});
      ready=(probe.headers.get('X-Export-Ready')==='1');
    } catch (errFetch) {
      ready=false;
    }
    if (refUnmounted.current) {
      return;
    }
    setBusy(false);
    if (!ready) {
      setErr(tx('adm.exportNoFile'));
      return;
    }
    downloadByUrl(url);
    onDone(res);
  }

  //кнопка "Выгрузить" в подвале окна
  useImperativeHandle(ref,()=>({run}));

  return (
    <div className="exportMsgsForm">
      <ScopeChooser
        idPrefix="exportMsgs"
        label={tx('adm.whatExport')}
        scopes={scopes}
        scope={scope}
        setScope={setScope}
        chatId={chatId}
        setChatId={setChatId}
        busy={busy}
        setBusy={setBusy}
        setErr={setErr}
        refUnmounted={refUnmounted}
      />
      <Form.Group>
        <Form.Label style={{fontWeight:600}}>{tx('adm.period')}</Form.Label>
        <Row>
          <Col xs={6}>
            <Form.Control type="date" id="exportMsgsDateFrom" title={tx('adm.dateFrom')} value={dateFrom} disabled={busy} onChange={(event)=>setDateFrom(event.target.value)}/>
          </Col>
          <Col xs={6}>
            <Form.Control type="date" id="exportMsgsDateTo" title={tx('adm.dateTo')} value={dateTo} disabled={busy} onChange={(event)=>setDateTo(event.target.value)}/>
          </Col>
        </Row>
      </Form.Group>
      <div className="text-muted" style={{fontSize:'0.85rem'}}>
        {tx('adm.exportHint')}
      </div>
      {(err!=='')?<div className="text-danger" style={{marginTop:'0.5rem'}}>{txs(err)}</div>:null}
    </div>
  );
});

//описание запрета аудио/видео чата {type:1 пользователь|2 группа|3 канал, id (null - все), name}
const callBanTitle=(ban)=>{
  const name=((typeof ban?.name==='string') && (ban.name!==''))?ban.name:`#${ban?.id}`;
  if (+ban?.type===1) {
    return (ban.id===null)?tx('adm.banAllUsers'):tx('adm.banUser',{name});
  }
  if (+ban?.type===2) {
    return (ban.id===null)?tx('adm.banAllGroups'):tx('adm.banGroup',{name});
  }
  return (ban?.id===null)?tx('adm.banAllChannels'):tx('adm.banChannel',{name});
}

//Отключение аудио/видео чата: кому/где. Запрос - через l1 (webRtc callBanSet): l2 пишет запрет в chat_call_bans
//(для "все" - только признак), l1 сразу применяет его к идущим звонкам. Ниже - действующие запреты (l2 callBansGet).
//Кнопка "Отключить" - в подвале WinModal (ref.run())
const CallBanForm=forwardRef(function CallBanForm({selectedUser,onDone,onBusy},ref) {
  const [scope,setScope]=useState((!!selectedUser)?'user':'allUsers'),
        [chatId,setChatId]=useState(null),
        [err,setErr]=useState(''),
        //действующие запреты: null - загружаются, {err} - не удалось получить
        [bans,setBans]=useState(null);
  const [busy,setBusy,refUnmounted]=useModalFormBusy(onBusy);

  useEffect(()=>{
    (async ()=>{
      const res=await callAdminApi('callBansGet');
      if (!refUnmounted.current) {
        setBans((Array.isArray(res?.rows))?res.rows:{err:(typeof res?.err==='string')?res.err:tx('adm.error')});
      }
    })();
  },[refUnmounted]);

  const scopes=[
    userScope(selectedUser),
    {value:'allUsers',label:tx('adm.scopeAllUsersBan')},
    {value:'allGroups',label:tx('adm.scopeAllGroups')},
    {value:'allChannels',label:tx('adm.scopeAllChannels')},
    {value:'group',label:tx('adm.scopeGroup')}
  ];

  const run=async ()=>{
    if (busy) {
      return;
    }
    const scopeParams=getScopeParams(scope,selectedUser,chatId);
    if (scopeParams===null) {
      setErr(tx('adm.findGroup'));
      return;
    }
    setErr('');
    setBusy(true,true);
    let res;
    try {
      res=await api.webRtc({type:'callBanSet',...scopeParams});
    } catch (errApi) {
      res={err:errApi?.message};
    }
    if (refUnmounted.current) {
      return;
    }
    setBusy(false);
    if (res?.ok!==true) {
      setErr((typeof res?.err==='string')?res.err:tx('srv.callBanSetFailed'));
      return;
    }
    onDone(res);
  }

  //кнопка "Отключить" в подвале окна
  useImperativeHandle(ref,()=>({run}));

  const firstUpper=(t)=>t.charAt(0).toUpperCase()+t.slice(1);
  return (
    <div className="callBanForm">
      <ScopeChooser
        idPrefix="callBan"
        label={tx('adm.whereBan')}
        scopes={scopes}
        scope={scope}
        setScope={setScope}
        chatId={chatId}
        setChatId={setChatId}
        busy={busy}
        setBusy={setBusy}
        setErr={setErr}
        refUnmounted={refUnmounted}
      />
      <div className="callBanList" style={{marginBottom:'0.5rem'}}>
        <div style={{fontWeight:600}}>{tx('adm.activeBans')}</div>
        {(bans===null)?
          <div className="text-muted">{tx('common.loading')}</div>
          :(!Array.isArray(bans))?
            <div className="text-danger">{tx('adm.bansFailed',{err:txs(bans.err)})}</div>
            :(bans.length===0)?
              <div className="text-muted">{tx('adm.noBans')}</div>
              :<ul style={{margin:0,paddingLeft:'1.2rem',maxHeight:'8rem',overflowY:'auto'}}>
                {bans.map(el=><li key={`${el.type}_${el.id}`}>{firstUpper(callBanTitle(el))}</li>)}
              </ul>
        }
      </div>
      <div className="text-muted" style={{fontSize:'0.85rem'}}>
        {tx('adm.banHint')}
      </div>
      {(err!=='')?<div className="text-danger" style={{marginTop:'0.5rem'}}>{txs(err)}</div>:null}
    </div>
  );
});

export function userInputs(type,row={},keys,isPublic) {
  isPublic=(isPublic===true);
  //const isJquery=row && typeof row.jquery === 'string';
  const isJquery=row && row instanceof HTMLElement;
  if (row===undefined) {
    row={};
  }
  else if (!isJquery) {
    row={...row};
  }
  /*console.log($(row).find('input.birthday').val());
  console.log($(row).find('input.status').val());*/
  
  //правила символов текущего языка интерфейса (строго: ФИО, название/описание группы)
  const langR=getLangRules(getLang());
  const all={
      fio:{
        label:'*'+tx('user.fio'),
        id:"inputName",
        fldName:'fio',
        checkText:true,
        required:true,
        defaultValue:(type==='edit')?((!isJquery)?row['fio']:$(row).find('td#FIO').text().trim()):null,
        //символы и длина - по языку интерфейса (langRules.js)
        minlength:langR.fio.min,
        maxlength:langR.fio.max,
        patternCustom:langR.fio.pattern,
        patternTxt:tx('user.fioPattern'),                      
      },
      login:{
        label:'*'+tx('olap.colLogin'),
        id:"inputLogin",
        fldName:'login',
        defaultValue:(type==='edit')?((!isJquery)?row['login']:$(row).find('td#LOGIN').text()):null,        
        checkText:true,                      
        required:true,
        patternCustom:/^[a-zA-Z0-9_.-]{6,100}$/,
        patternTxt:tx('user.loginPattern'),
        minlength:6,
        maxlength:100        
      },
      password:{
        label:(!isPublic)?'':'*'+tx('common.password'),
        id:"inputPassword",
        type:"string",
        fldName:'password',
        defaultValue:((type==='add') && (!isPublic))?genPwd():null,
        checkText:true,                      
        required:(type==='add'),
        readOnly:((type==='add') && (!isPublic)),
        minlength:8,
        maxlength:32,
        patternCustom:new RegExp(getPatternForLKK().pattern),
        patternTxt:getPatternForLKK().patternTxt,
        autoComplete:'off',
        styleDivForIBCDef:{marginBottom:0},
        placeholderDef:(type==='edit')?tx('common.newPwd'):null,
        eyeVis:true
      },
      email:{
        label:'*Email',
        id:"inputEmail",
        type:"email",
        required:true,
        checkText:true,
        fldName:'email',
        defaultValue:(type==='edit')?((!isJquery)?row['email']:$(row).find('td#EMAIL').text()):null
      },
      phone:{
        label:tx('olap.colPhone'),
        id:"inputPhone",
        fldName:'phone',
        defaultValue:(type==='edit')?((!isJquery)?row['phone']:$(row).find('td#PHONE').text()):null,
        checkText:true,                      
        required:false,
        patternCustom:/^8\d{10}$/,
        patternTxt:tx('user.phonePattern'),
        minlength:11,
        maxlength:11,
        placeholderDef:'8(xxx)xxx-xx-xx',
        beforeCheckValue:(value,flBlur,thisIBC)=>{
          if ((typeof value==='string') && (value.length>1)) {
            const sF=value.substring(0,2);
            if (sF==='+7') {
              value='8'+value.substring(2);
              thisIBC.setState({value});   
            }
          }
          return value;
        }
      },
      birthday:{
        label:tx('user.birthday'),
        id:"inputBirthday",
        fldName:'birthday',
        defaultValue:(type==='edit')?((!isJquery)?row['birthday']:$(row).find('input.birthday').val()):null,
        checkText:true,
        type:'date'
      },
      sex:{
        label:tx('user.sex'),
        id:"inputSex",
        fldName:'sex',
        multiple:false,
        enableFiltering:false,
        options:[
          {value:-1,label:tx('user.sexNone')},
          {value:1,label:tx('user.sexMale')},
          {value:2,label:tx('user.sexFemale')},
          {value:3,label:tx('user.sexOther')}
        ],
        defSelect:(type==='edit')?((!isJquery)?row['sex']:+$(row).find('input.sex').val()):-1,                        
      },
      status:{
        label:'*'+tx('user.status'),
        id:"inputStaus",
        fldName:'status',
        multiple:false,
        enableFiltering:false,
        options:[
          {value:1,label:tx('user.status1')},
          {value:4,label:tx('user.status4')},
          {value:5,label:tx('user.status5')},
        ],
        defSelect:(type==='edit')?((!isJquery)?row['status']:+$(row).find('input.status').val()):((!isPublic)?4:1),                        
      },
      groupName:{
        label:'*'+tx('group.name'),
        id:"groupName",
        fldName:'name',
        checkText:true,
        required:true,
        defaultValue:(type==='edit')?((!isJquery)?row['fio']:$(row).find('td#FIO').text().trim()):null,
        minlength:langR.groupName.min,
        maxlength:langR.groupName.max,
        patternCustom:langR.groupName.pattern,
        patternTxt:tx('group.namePattern'),                      
      },
      groupSysname:{
        label:'*'+tx('group.sysname'),
        id:"groupSysname",
        fldName:'sysname',
        checkText:true,
        required:true,
        defaultValue:(type==='edit')?((!isJquery)?row['sysname']:$(row).find('td#SYSNAME').text().trim()):null,
        minlength:2,
        maxlength:100,
        patternCustom:/^[A-Za-z0-9_-]{2,150}$/,
        patternTxt:tx('group.sysnamePattern'),                      
      },
      groupDesc:{
        label:tx('group.desc'),
        as:'textarea',
        rows:2,
        id:"groupDesc",
        fldName:'group_desc',
        checkText:true,
        required:false,
        minlength:langR.groupDesc.min,
        maxlength:langR.groupDesc.max,
        patternCustom:langR.groupDesc.pattern,
        patternTxt:tx('group.descPattern'),
        defaultValue:(type==='edit')?((!isJquery)?row['group_desc']:$(row).find('td#GROUP_DESC').text().trim()):null,                             
      },
      groupIsPublicPrivate:{
        label:'*'+tx('group.access'),
        name:'groupIsPublicPrivate',
        data:[
          {value:0,label:tx('group.private')},
          {value:1,label:tx('group.public')}
        ],
        defaultValue:(type==='edit')?parseInt(row['phone']):0
      }
  }
  all.password2={...all.password};
  all.password2.label=tx('user.pwdAgain');
  all.password2.id=all.password2.id+'2';  
  const resAll=[];
  for (const key of keys) {
    resAll[key]=all[key]  
  }
  return resAll;
}

export function userInputsBuild(
  inputsProps,
  {
    typeBuild=1,
    promiseGenSave=undefined,
    refCustomAlert
  }={typeBuild:1}) 
{  
  const resObj={};
  const selType=['status','sex'];
  const radioType=['groupIsPublicPrivate'];  
  const currUser=getAuth();
  for (const key in inputsProps) {
    resObj[key]={
      r:createRef(),
      t:'input'
    }
    if (selType.indexOf(key)>-1) {
      resObj[key].t='select';
      
      const actionChange=async (...paramsIn)=>{
        var thisV;
        if (inputsProps[key]?.multiple===true) {
          thisV=paramsIn[0];
        }
        else {
          thisV=paramsIn[2];
        }  
        if ((typeBuild===2) && 
            (!((typeof thisV.props.obj.offSave==='boolean') && (thisV.props.obj.offSave))) &&
            (((!inputsProps[key].multiple) 
              || (inputsProps[key].multiple && (Array.isArray(thisV.state.checkedOptions)) && (thisV.state.checkedOptions.length>0))
              )
            )
            ) 
        {
          let promiseSave=promiseGenSave;            
          //когда необходимо сохранять изменения каждого атрибута
          promiseSave(key,thisV.state.checkedOptions).then(async res=>{
            var errTxt=tx('user.saveFieldFailed',{field:thisV.props.obj.label}),
                isErr=false;
            if (typeof res==='object') { 
              if (!((res.hasOwnProperty('r')) && (res.r===1))) {
                isErr=true;
                if (res.hasOwnProperty('err')) {
                  errTxt=res.err;
                }
              } 
            }
            if (isErr) {
              if (!!thisV.props.obj.afterErrSave) {
                await thisV.props.obj.afterErrSave(res,thisV,errTxt);  
              }
              else {
                refCustomAlert.current.handleShow(errTxt);
              }
            }
            else if (!!thisV.props.obj.afterSuccessSave) {
              await thisV.props.obj.afterSuccessSave(res,thisV)  
            }
          });
        }
      }
      if (inputsProps[key]?.multiple===true) {
        inputsProps[key].handleDropdownHidden=actionChange;
      }
      else {
        inputsProps[key].handleChange=actionChange;  
      }                            
      
      if (Array.isArray(inputsProps[key].validOptions)) {
        var newOptions=[];
        for (const el of inputsProps[key].options) {
          if (inputsProps[key].validOptions.includes(el.value)) {
            newOptions.push(el);  
          }
        }
        inputsProps[key].options=newOptions;
      }    
    }
    else if (radioType.includes(key)) {
      resObj[key].t='radio';
    }
    else if (typeBuild===2) {
      inputsProps[key].afterBlur=async (thisV)=>{
        //имеет смысл только для 2 типа сборки (typeBuild)
        if ((typeBuild===2) && (!thisV.state.isInvalid) 
            && (!((typeof thisV.props.obj.offSave==='boolean') && (thisV.props.obj.offSave)))
            && (thisV.state.value!==currUser[key])
           ) 
        {
          let isOk=true;
          const params={key,value:thisV.state.value};
          if (!!thisV.props.obj.beforePromiseSave) {
            isOk=await thisV.props.obj.beforePromiseSave(params,thisV);
          }
          if (isOk) {
            //когда необходимо сохранять изменения каждого атрибута
            let promiseSave=promiseGenSave;          
            promiseSave(params.key,params.value).then(async res=>{
              var errTxt=tx('user.saveFailed'),
                  isErr=true;
              if (typeof res==='object') { 
                if (res?.r!==1) {
                  if (res.hasOwnProperty('err')) {
                    errTxt=res.err;
                  }
                }
                else {
                  isErr=false;                
                } 
              }
              if (isErr) {
                if (!!thisV.props.obj.afterErrSave) {
                  await thisV.props.obj.afterErrSave(res,thisV,errTxt);  
                }
                else {
                  thisV.setState({isInvalid:true,invalidText:errTxt});
                }                  
              }
              else if ((!isErr) && (!!!thisV.props.obj.afterSuccessSave)) {
                currUser[key]=thisV.state.value;
              }
              else if ((!isErr) && (!!thisV.props.obj.afterSuccessSave)) {              
                await thisV.props.obj.afterSuccessSave(res,thisV)  
              }
            });
          }
        }  
      }
    }  
  };

  for (const key in inputsProps) {
    if (selType.indexOf(key)>-1) {
      resObj[key].v=<MultiselectBoot ref={resObj[key].r} 
        obj={inputsProps[key]}
      />  
    }
    else if (radioType.includes(key)) {
      resObj[key].v=<RadioGroupC
        ref={resObj[key].r}
        obj={inputsProps[key]}
      />
    }
    else {  
      resObj[key].v=<BootstrapInput ref={resObj[key].r} obj={inputsProps[key]}/>;
    }  
  }
  const check=()=>{
    var err=false;
    for (const key in resObj) {
      if (resObj[key].t==='select') {
        if ((resObj[key].r.current.multiple) 
             && ((!Array.isArray(resObj[key].r.current.state.checkedOptions)) 
                 || (resObj[key].r.current.state.checkedOptions.length===0)
                )
           )            
        {
          err=true;
        }                
      }
      else if (resObj[key].t==='input') {
        //ссылки на некоторые элементы могут быть добавлены для целей анимации и т.п., избегаем проверок их
        if ((resObj[key].hasOwnProperty('v')) && (!resObj[key].r.current.checkValue())) {
          err=true;  
        }
      }  
    }
    return err;      
  }
  const buttonGenPwd=<Button
      style={{
        margin: '0 0.7rem',
        height: 'auto',
        lineHeight: 'normal',
        padding: '0 0.3rem'
      }} 
      onClick={()=>{
        const pwdNew=genPwd();
        resObj.password.r.current.setState(
          {value:pwdNew,isInvalid:false,invalidText:'',type:'string'}
        )
        /*if (resObj.hasOwnProperty('password2')) {
          resObj.password2.r.current.setState(
            {value:pwdNew,isInvalid:false,invalidText:''}
          );
        }*/ 
      }}
  >
    {tx('common.genPwd')}
  </Button>;
  const dataAdd=(dataIn)=>{
    for (const key in resObj) {
      dataIn[key]=(resObj[key].t==='select')?resObj[key].r.current.state.checkedOptions:resObj[key].r.current.state.value;  
    }
  }
  return {
    i:resObj,
    check,
    buttonGenPwd,
    dataAdd
  }
}

export function blockGen(type,inputsAllBuild,keysGen) {
  var blockS=[];
  for (const key of keysGen) {    
    blockS.push(<Row>
      {inputsAllBuild.i[key].v}
      {((type!=='add') && (key==='password')) ?
        inputsAllBuild.buttonGenPwd
        :null
      }	
    </Row>)
  }
  return blockS;
}

export async function userCard(
  refModalStage, 
  refCustomAlert, 
  row, 
  type, 
  promise, 
  isPublic
) 
{
  //const userInfo=getAuth();
  isPublic=(isPublic===true);
  if (typeof row!=='object') {
    row={};
  }

  const 
    refCaptchaReg=createRef(),
    refAgreement=createRef();

  const keysInput=['fio','login','password','email'];
  if (!isPublic) {
    keysInput.push('phone','birthday','sex','status');  
  }  

  const inputsAll=userInputs(type,row,keysInput,isPublic);
  if (!isPublic) {
    inputsAll.login.afterBlur=async (thisV)=>{
      if (!thisV.state.isInvalid) {
        let response1=await api.forms.admin.users.getCountLogin(
          type,
          thisV.state.value,
          (type==='add')?null:((row && row instanceof HTMLElement)?+$(row).find('td#FIO input.userId').val():row.user_id)
        );
        if ((Array.isArray(response1)) && (response1[0].COUNT>0)) {
          thisV.setState({isInvalid:true,invalidText:tx('adm.exists')});
        }
      };
    };
    inputsAll.email.afterBlur=async (thisV)=>{
      if (!thisV.state.isInvalid) {
        let response1=await api.forms.admin.users.getCountEmail(
          type,
          thisV.state.value,
          (type==='add')?null:((row && row instanceof HTMLElement)?+$(row).find('td#FIO input.userId').val():row.user_id)
        );
        if ((Array.isArray(response1)) && (response1[0].COUNT>0)) {
          thisV.setState({isInvalid:true,invalidText:tx('adm.exists')});
        }
      };
    };
  }

  const refBuild=createRef({});

  const inputsAllBuild=userInputsBuild(inputsAll);
  refBuild.current=inputsAllBuild;

  const ButtonGenPwd=()=>{
    if ((type!=='add') || (isPublic)) {
      return inputsAllBuild.buttonGenPwd;
    }
    else {
      return null;
    }
  }   

  var nextButtonLabel=tx('common.add');
  if (isPublic) {
    nextButtonLabel=tx('common.next');
  }
  else if (type==='edit') {
    nextButtonLabel=tx('common.change');
  }
  refModalStage.current.setState({
    modalShow:true,
    size:'md',
    header:(type==='add')?((isPublic)?tx('enter.register'):tx('user.add')):tx('user.edit'),
    nextButtonLabel,
    handleButtonNext:async(thisVm)=>{
      let err=false;
      const isJquery=row && row instanceof HTMLElement;
      err=inputsAllBuild.check();
      if ((!err) && (isPublic)) {
        err=!(await refCaptchaReg.current.checkValue());  
      }            
      if ((isPublic) && (!refAgreement.current.state.checked)) {
        err=true;
        refCustomAlert.current.handleShow(tx('user.consentRequired'));  
      }
      if (err) {
        return;
      }
      const data={
        typeAction:type
      };
      inputsAllBuild.dataAdd(data);
      if (type==='edit') {
        data.user_id=(!isJquery)?row['user_id']:+$(row).find('td#FIO input.userId').val();  
      }
      else if (isPublic) {
        data.captcha=refCaptchaReg.current.state.value;  
        data.captchaKey=refCaptchaReg.current.state.key;
      }
      promise(data,inputsAllBuild)                
    },
    body:<Container fluid>
            <Row>              
                {inputsAllBuild.i.fio.v}
            </Row>
            <Row>
              {inputsAllBuild.i.login.v}
            </Row>
            <Row> 
              {inputsAllBuild.i.password.v} 
              <ButtonGenPwd/>              
            </Row>              
            <Row>
              {inputsAllBuild.i.email.v}
            </Row>
            {(!isPublic)?
            <>
              <Row>
                {inputsAllBuild.i.phone.v}            
              </Row>
              <Row>
                {inputsAllBuild.i.birthday.v}            
              </Row>
              <Row>
                {inputsAllBuild.i.sex.v}            
              </Row>
            </>
            :null
            }
            <Row>              
              {(!isPublic)?
              inputsAllBuild.i.status.v                            
              :<Captcha 
                ref={refCaptchaReg}
                obj={{
                  componentDidMount:(resHG,thisVC)=>{
                    if (!resHG) {
                      refModalStage.current.setDefState();
                      refCustomAlert.current.handleShow(tx('common.captchaRate'));
                    }  
                  }
                }}
              />
              }
            </Row>                                                            
            {(isPublic)?
              <Row>
                <BootstrapCheckbox
                  ref={refAgreement}
                  obj={{
                    label: <span>{tx('user.consent',{consent:<a style={{display:'inline-block',textDecoration:'underline'}}>{tx('user.consentLink')}</a>,policy:<a style={{display:'inline-block',textDecoration:'underline'}}>{tx('user.policyLink')}</a>})}</span>,
                    defaultChecked:false,
                    classDivRoot:'divRootCheckbox',
                    styleDivRoot:{marginLeft:`0.9rem`,marginBottom:'0 !important'}                    
                  }}  
                />
              </Row>
              :null
            }
          </Container>
  });
}

export function checkValues(resObj){
  var err=false;
  for (const key in resObj) {
    if (resObj[key].t==='select') {
      if ((resObj[key].r.current.multiple) 
            && ((!Array.isArray(resObj[key].r.current.state.checkedOptions)) 
                || (resObj[key].r.current.state.checkedOptions.length===0)
              )
          )            
      {
        err=true;
      }                
    }
    else {
      //ссылки на некоторые элементы могут быть добавлены для целей анимации и т.п., избегаем проверок их
      if ((resObj[key].hasOwnProperty('v')) && (!resObj[key].r.current.checkValue())) {
        err=true;  
      }
    }  
  }
  return !err;      
}

export function getModalActivationConfirm(refModalStage,params,response,promiseCheck,setRes) {
  const refInputCode=createRef(),
        refDivTimer=createRef(),
        refRegenActivateCode=createRef();                                                                                                            
  refModalStage.current.setState({
    modalShow:true,
    size:'sm',
    header:tx('user.emailConfirm'),
    nextButtonLabel:tx('common.next'),
    bodyStyle:{padding:'0 1em'},
    handleButtonNext:async(thisVm)=>{
      if ((refInputCode.current.checkValue()) && (refDivTimer.current.state.timeLeft>0)) {
        const code=refInputCode.current.state.value;
        let objPCC;              
        if ((params.activateCodeConfirmType==='registration') || (params.activateCodeConfirmType==='rememberPwd')) {
          objPCC={
            funcName:'activationCodeConfirm',
            email:params.email,
            code
          };
          if (params.activateCodeConfirmType==='rememberPwd') {
            objPCC.password=params.password;
          }
        }
        else if (params.activateCodeConfirmType==='userChangeEmail') {
          objPCC={
            funcName:'confirm',
            code
          };  
        }
        else {
          throw 'Неопределенный тип вызова';
        }                

        promiseCheck(objPCC).then((response2)=>{
          let errTxt=tx('user.codeCheckError'),
              ok=false;
          if ((typeof response2?.data==='object') && (response2.data.hasOwnProperty('err'))) {
            if (response2.data.err===0) {
              ok=true; 
              thisVm.setDefState();
              setRes(params);
            }
            else if (response2.data.hasOwnProperty('txt')) {
              errTxt=txs(response2.data.txt);
            }
          }
          if (!ok) { 
            refInputCode.current.setState({isInvalid:true,invalidText:errTxt});
          }
        });
      }
      else if (refDivTimer.current.state.timeLeft<=0) {
        refDivTimer.current.setState({divStyle:{display:'none'}});
        refRegenActivateCode.current.style.display='block';
        refInputCode.current.setState({isInvalid:true,invalidText:tx('user.codeExpired')});  
      }
    },
    body:<Container fluid>
            <Row>
              <BootstrapInput
                ref={refInputCode}
                obj={{
                  label:tx('user.emailCode'),
                  id:"inputEmailCode",
                  flCheckValue:true,
                  required:true,
                  minlength:6,
                  maxlength:6,
                  patternCustom:/^[0-9a-fA-F]{6}$/,
                  patternTxt:tx('user.codePattern'),
                  autoComplete:'off',
                  style:{width: '13em'}                      
                }}
              />                                              
            </Row>
            <Row>
              <DivText 
                ref={refDivTimer}
                obj={{
                  header:tx('user.left'),
                  headerStyle:{color:'red', fontWeight:800},
                  valueStyle:{color:'red'},
                  componentDidMount:(thisV)=>{
                    thisV.setState(
                      {
                        timeLeft:response.maxSecEmailConfirm,                                                        
                      },
                      ()=>{
                        thisV.state.timer = setInterval(() => {                                                                
                          --thisV.state.timeLeft;
                          if (thisV.state.timeLeft>=0) {
                            const minutes = Math.floor(thisV.state.timeLeft / 60),
                                  seconds = thisV.state.timeLeft % 60,
                                  txtT=`${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
                            thisV.setState({value:txtT});
                          }
                          else {
                            clearInterval(thisV.state.timer);
                            delete thisV.state.timer;                              
                            thisV.setState({divStyle:{display:'none'}});
                            refRegenActivateCode.current.style.display='block';  
                          }
                        }, 1000);
                      }
                    );
                  },
                  componentWillUnmount:(thisV)=>{
                    if (thisV.state.hasOwnProperty('timer')) {
                      clearInterval(thisV.state.timer);
                    }
                  }  
                }}
              />
            </Row>
            <Row>
                <a
                  ref={refRegenActivateCode}
                  style={{display:'none',cursor: 'pointer',textDecoration: 'underline'}}
                  onClick={()=>{
                    const objRegen={
                      funcName:'regenAuthCode',
                      email:params.email,
                      //язык письма с новым кодом
                      lang:getLang()
                    }
                    promiseCheck(objRegen).then((response3)=>{
                      let ok=false,
                          err=tx('user.resendFailed');
                      if ((typeof response3?.data==='object') && (response3.data.hasOwnProperty('err'))) {
                        if (response3.data.err===0) {
                          ok=true;
                          refModalStage.current.setState(
                            refModalStage.current.defState,
                            ()=>{ 
                              getModalActivationConfirm(refModalStage,params,response3.data,promiseCheck,setRes);
                            }
                          );
                        }
                        else if (response3.data.hasOwnProperty('txt')) {
                          err=txs(response3.data.txt);  
                        }
                      }
                      if (!ok) {
                        refInputCode.current.setState({isInvalid:true,invalidText:err});  
                      }  
                    });  
                  }}
                >
                  {tx('user.resend')}
                </a>
            </Row>
          </Container>
  });
}

export default Users;
