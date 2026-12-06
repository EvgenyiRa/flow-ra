import React,{ useRef,useState,useEffect,createRef } from 'react';
import { IoMdSettings } from 'react-icons/io';
import WinModal from './WinModal';
import MultiselectBoot from './MultiselectBoot';
import CheckboxC from './CheckboxC';
import useStoreMediaSettings,{getDeviceId,fullKind,isVirtualDevice,isAudioOutputSupported} from '../store/mediaSettings';
import {tx} from '../i18n.js';

//значение пункта "выбранный в системе" (пустое значение в списке выбора не используем)
const sysValue='__system__';

//окно настроек должно быть поверх окна звонка (у него z-index 1060)
const css=`
  .mediaSettingsModal { z-index: 1075; }
  .mediaSettingsBackdrop { z-index: 1070; }
  .mediaSettingsModal .ms-note { font-size: .85rem; color: #6c757d; margin: .25rem 1rem .5rem; max-width: 340px; }
  .mediaSettingsModal .ms-note-warn { color: #a66a00; }
`;

//пункты списка устройств: первым - выбранное в системе
const deviceOptions=(st,kind)=>{
  const list=st.devices.filter(d=>d.kind===fullKind(kind)),
        def=list.find(d=>d.deviceId==='default'),
        sysName=((def) && (def.label))?def.label.replace(/^(default|по умолчанию|默认)\s*-\s*/i,''):'';
  const options=[{value:sysValue,label:(sysName)?tx('ms2.systemDefaultName',{name:sysName}):tx('ms2.systemDefault')}];
  let n=0;
  for (const d of list) {
    if ((isVirtualDevice(d)) || (!d.deviceId)) {
      continue;
    }
    n++;
    options.push({value:d.deviceId,label:d.label || tx('ms2.deviceN',{kind,n})});
  }
  const cur=getDeviceId(kind);
  if ((cur) && (!options.some(o=>o.value===cur))) {
    //список устройств неизвестен (нет доступа), а устройство сохранено - оставляем его в списке, чтобы не потерять выбор
    options.push({value:cur,label:st[`${kind}Label`] || tx('ms2.savedDevice')});
  }
  (options.find(o=>o.value===(cur || sysValue)) || options[0]).selected=true;
  return options;
}

const labelOf=(st,kind,id)=>{
  if (!id) {
    return '';
  }
  const d=st.devices.find(el=>(el.kind===fullKind(kind)) && (el.deviceId===id));
  return (d)?d.label:((id===st[`${kind}DeviceId`])?st[`${kind}Label`]:'');
}

//кнопка настроек аудио/видео источников + модальное окно
//props:
//  variant - 'icon' (иконка, как в панели отправки чата) | 'button' (иконка внутри <button>, как в звонке)
//  size, className, style, title - вид кнопки
//  disabled - кнопка недоступна
//  hideOrientation - не показывать выбор ориентации (нужна только для записи видеосообщений)
//  noPermissionRequest - не запрашивать доступ к устройствам при открытии (например, во время демонстрации экрана)
//  onSave(changed) - настройки сохранены; changed: {audio, audioOutput, video, flash, orientation} - что изменилось
//                    (новый аудиовыход применяется ко всему звуку на странице автоматически, в store/mediaSettings)
function MediaSettings(props) {
  const refWinModal=useRef(null),
        refMounted=useRef(true);
  const [busy,setBusy]=useState(false);

  useEffect(()=>{
    refMounted.current=true;
    return ()=>{
      refMounted.current=false;
    }
  },[]);

  const showModal=(errText)=>{
    if ((!refMounted.current) || (!refWinModal.current)) {
      return;
    }
    const st=useStoreMediaSettings.getState();
    const refSelAudio=createRef(),
          refSelAudioOutput=createRef(),
          refSelVideo=createRef(),
          refSelOrientation=createRef(),
          refCheckBoxFlash=createRef();
    const canOutput=isAudioOutputSupported();
    const prev={
      audio:getDeviceId('audio'),
      audioOutput:getDeviceId('audioOutput'),
      video:getDeviceId('video'),
      flash:st.flash,
      orientation:st.orientation
    };
    const notes=[];
    if (errText) {
      notes.push(errText);
    }
    if (st.audioMissing) {
      notes.push((st.audioLabel)?tx('ms2.micMissing',{name:st.audioLabel}):tx('ms2.micMissingSaved'));
    }
    if ((canOutput) && (st.audioOutputMissing)) {
      notes.push((st.audioOutputLabel)?tx('ms2.outMissing',{name:st.audioOutputLabel}):tx('ms2.outMissingSaved'));
    }
    if (st.videoMissing) {
      notes.push((st.videoLabel)?tx('ms2.camMissing',{name:st.videoLabel}):tx('ms2.camMissingSaved'));
    }
    const selectAudio={
      label:tx('ms2.audioIn'),
      id:'msAudio',
      options:deviceOptions(st,'audio')
    };
    const selectAudioOutput={
      label:tx('ms2.audioOut'),
      id:'msAudioOutput',
      options:deviceOptions(st,'audioOutput')
    };
    const selectVideo={
      label:tx('ms2.videoIn'),
      id:'msVideo',
      options:deviceOptions(st,'video')
    };
    const selectOrientation={
      label:tx('ms2.orientation'),
      id:'msOrientation',
      options:[
        {label:tx('ms2.landscape'),value:'landscape',selected:(st.orientation==='landscape')},
        {label:tx('ms2.portrait'),value:'portrait',selected:(st.orientation!=='landscape')},
      ]
    };
    const checkboxObj={
      title:tx('ms2.flashTitle'),
      label:tx('ms2.flash'),
      id:'msFlash',
      styleDivRoot:{marginLeft:'1rem'},
      defaultChecked:st.flash
    };
    refWinModal.current.setState({
      modalShow:true,
      header:tx('ms2.title'),
      nextButtonLabel:tx('common.save'),
      className:'mediaSettingsModal',
      backdropClassName:'mediaSettingsBackdrop',
      handleButtonNext:(thisV)=>{
        const stNow=useStoreMediaSettings.getState();
        const val=(ref,kind)=>{
          const v=ref.current?.state.checkedOptions;
          if (typeof v!=='string') {
            return prev[kind];
          }
          return (v===sysValue)?'':v;
        }
        const patch={
          audioDeviceId:val(refSelAudio,'audio'),
          videoDeviceId:val(refSelVideo,'video'),
          flash:(refCheckBoxFlash.current)?!!refCheckBoxFlash.current.state.checked:prev.flash
        };
        patch.audioLabel=labelOf(stNow,'audio',patch.audioDeviceId);
        patch.videoLabel=labelOf(stNow,'video',patch.videoDeviceId);
        if (refSelAudioOutput.current) {
          patch.audioOutputDeviceId=val(refSelAudioOutput,'audioOutput');
          patch.audioOutputLabel=labelOf(stNow,'audioOutput',patch.audioOutputDeviceId);
        }
        if ((!props.hideOrientation) && (refSelOrientation.current)) {
          patch.orientation=refSelOrientation.current.state.checkedOptions;
        }
        stNow.setSettings(patch);
        //новый аудиовыход применяется ко всему звуку на странице в store/mediaSettings
        const changed={
          audio:(getDeviceId('audio')!==prev.audio),
          audioOutput:(getDeviceId('audioOutput')!==prev.audioOutput),
          video:(getDeviceId('video')!==prev.video),
          flash:(patch.flash!==prev.flash),
          orientation:(useStoreMediaSettings.getState().orientation!==prev.orientation)
        };
        thisV.setDefState();
        if (typeof props.onSave==='function') {
          props.onSave(changed);
        }
      },
      bodyStyle:{padding:'0.3rem 0'},
      body:<div style={{position:'relative',width:'fit-content',margin:'auto'}}>
              {notes.map((text,i)=>
                <div key={i} className='ms-note ms-note-warn'>{text}</div>
              )}
              <MultiselectBoot
                ref={refSelAudio}
                obj={selectAudio}
              />
              {(canOutput)?
                <MultiselectBoot
                  ref={refSelAudioOutput}
                  obj={selectAudioOutput}
                />
                :
                <div className='ms-note'>{tx('ms2.noOutputSelect')}</div>
              }
              <MultiselectBoot
                ref={refSelVideo}
                obj={selectVideo}
              />
              {(!props.hideOrientation)?
                <MultiselectBoot
                  ref={refSelOrientation}
                  obj={selectOrientation}
                />
                :null
              }
              <CheckboxC
                ref={refCheckBoxFlash}
                obj={checkboxObj}
              />
            </div>
    });
  }

  //перед открытием - актуальный список устройств (подключенные/отключенные с прошлого раза)
  const open=async (e)=>{
    if (e && e.preventDefault) {
      e.preventDefault();
    }
    if ((busy) || (props.disabled)) {
      return;
    }
    setBusy(true);
    let res;
    try {
      res=await useStoreMediaSettings.getState().refreshDevices({askPermission:!props.noPermissionRequest});
    } catch (err) {
      res={error:err};
    }
    if (!refMounted.current) {
      return;
    }
    setBusy(false);
    showModal((res?.error)?tx('ms2.noAccess'):undefined);
  }

  const title=props.title || tx('ms2.title');
  return (
    <>
      <style>{css}</style>
      {(props.variant==='button')?
        <button
          type='button'
          className={props.className}
          style={props.style}
          title={title}
          disabled={(busy) || (!!props.disabled)}
          onClick={open}
        >
          <IoMdSettings/>
        </button>
        :
        <IoMdSettings
          size={props.size}
          title={title}
          className={props.className}
          style={{...(props.style || {}),...((busy)?{opacity:0.5}:{})}}
          onClick={open}
        />
      }
      <WinModal ref={refWinModal}/>
    </>
  );
}

export default MediaSettings;
