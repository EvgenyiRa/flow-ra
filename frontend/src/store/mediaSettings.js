import { create } from 'zustand';
import {tx} from '../i18n.js';

//настройки источников аудио/видео (микрофон, камера, ориентация, вспышка):
//общие для записи медиасообщений в чате и для аудио/видео звонков.
//сохраняются в localStorage и восстанавливаются при открытии страницы.
//если сохранённое устройство не найдено среди подключенных - используется устройство, выбранное в системе;
//сам выбор пользователя при этом не стирается: устройство подключат снова - оно снова будет использоваться

const lsKey='mediaSettings',
      //последний полученный список устройств (сохраняется при выходе из учётной записи, см. system.js)
      lsDevicesKey='userMediaDevices';

const defSettings={
  //'' - устройство, выбранное в системе
  videoDeviceId:'',
  //название устройства - чтобы найти его, если сменился deviceId (например, после очистки данных сайта)
  videoLabel:'',
  audioDeviceId:'',
  audioLabel:'',
  //аудиовыход - куда выводится звук (собеседник в звонке, медиасообщения, сигнал вызова)
  audioOutputDeviceId:'',
  audioOutputLabel:'',
  orientation:'portrait',
  flash:false
};

//виды устройств в настройках: камера, микрофон, аудиовыход
const kinds=['video','audio','audioOutput'];

const hasMediaDevices=()=>!!((typeof navigator!=='undefined') && (navigator.mediaDevices));

const readSaved=()=>{
  const res={...defSettings};
  try {
    const saved=JSON.parse(localStorage.getItem(lsKey) || 'null');
    if ((saved) && (typeof saved==='object')) {
      for (const key in defSettings) {
        if (typeof saved[key]===typeof defSettings[key]) {
          res[key]=saved[key];
        }
      }
    }
  } catch (err) {
    console.warn('[mediaSettings] не удалось прочитать сохранённые настройки',err);
  }
  if ((res.orientation!=='portrait') && (res.orientation!=='landscape')) {
    res.orientation=defSettings.orientation;
  }
  return res;
}

const writeSaved=(state)=>{
  const toSave={};
  for (const key in defSettings) {
    toSave[key]=state[key];
  }
  try {
    localStorage.setItem(lsKey,JSON.stringify(toSave));
  } catch (err) {
    console.warn('[mediaSettings] не удалось сохранить настройки',err);
  }
}

const readCachedDevices=()=>{
  try {
    const list=JSON.parse(localStorage.getItem(lsDevicesKey) || '[]');
    return (Array.isArray(list))?list:[];
  } catch (err) {
    return [];
  }
}

//kind: 'video' | 'audio' | 'audioOutput'
export const fullKind=(kind)=>({video:'videoinput',audio:'audioinput',audioOutput:'audiooutput'})[kind];

//служебные устройства Chrome: 'default' - текущее системное, 'communications' - для связи (Windows)
export const isVirtualDevice=(d)=>((d.deviceId==='default') || (d.deviceId==='communications'));

//найти сохранённое устройство среди подключенных: {deviceId, missing}
const resolveDevice=(state,kind)=>{
  const id=state[`${kind}DeviceId`],
        label=state[`${kind}Label`];
  if (!id) {
    return {deviceId:'',missing:false};
  }
  if (!state.devicesVerified) {
    //нет доступа к списку устройств - проверить нельзя, пробуем сохранённое (при ошибке будет системное)
    return {deviceId:id,missing:false};
  }
  const list=state.devices.filter(d=>(d.kind===fullKind(kind)) && (!isVirtualDevice(d)));
  if ((kind==='audioOutput') && (list.length===0)) {
    //некоторые браузеры (Firefox) не показывают аудиовыходы в списке - проверить нельзя
    return {deviceId:id,missing:false};
  }
  if (list.some(d=>d.deviceId===id)) {
    return {deviceId:id,missing:false};
  }
  const byLabel=(label)?list.find(d=>d.label===label):undefined;
  if (byLabel) {
    return {deviceId:byLabel.deviceId,missing:false};
  }
  return {deviceId:id,missing:true};
}

//пересчитать признаки "устройство не найдено"; если устройство нашлось по названию - запомнить его новый deviceId
const withResolved=(state)=>{
  const res={...state};
  let idChanged=false;
  for (const kind of kinds) {
    const r=resolveDevice(res,kind);
    res[`${kind}Missing`]=r.missing;
    if (r.deviceId!==res[`${kind}DeviceId`]) {
      res[`${kind}DeviceId`]=r.deviceId;
      idChanged=true;
    }
  }
  return {res,idChanged};
}

//запрос доступа к камере и микрофону - без него браузер не отдаёт названия устройств
const requestPermission=async ()=>{
  const variants=[{audio:true,video:true},{audio:true,video:false},{audio:false,video:true}];
  let lastErr;
  for (const constraints of variants) {
    try {
      const stream=await navigator.mediaDevices.getUserMedia(constraints);
      stream.getTracks().forEach(t=>t.stop());
      return true;
    } catch (err) {
      lastErr=err;
      //пользователь запретил доступ - повторные запросы не нужны
      if ((err?.name==='NotAllowedError') || (err?.name==='SecurityError')) {
        break;
      }
    }
  }
  throw lastErr;
}

const enumerate=async ()=>{
  const list=await navigator.mediaDevices.enumerateDevices();
  return list
    .filter(d=>((d.kind==='videoinput') || (d.kind==='audioinput') || (d.kind==='audiooutput')))
    .map(d=>({deviceId:d.deviceId,kind:d.kind,label:d.label,groupId:d.groupId}));
}

const useStoreMediaSettings=create((set,get)=>({
  ...readSaved(),
  //подключенные камеры, микрофоны и аудиовыходы [{deviceId,kind,label,groupId}]
  devices:[],
  //список получен с названиями (есть доступ) - можно проверять, подключено ли сохранённое устройство
  devicesVerified:false,
  devicesLoaded:false,
  //сохранённое устройство не найдено - используется выбранное в системе
  videoMissing:false,
  audioMissing:false,
  audioOutputMissing:false,

  //сохранить настройки (частично): {videoDeviceId, videoLabel, audioDeviceId, audioLabel,
  //                                 audioOutputDeviceId, audioOutputLabel, orientation, flash}
  setSettings:(patch)=>{
    const {res}=withResolved({...get(),...patch});
    set(res);
    writeSaved(res);
  },

  setOrientation:(orientation)=>{
    if (get().orientation!==orientation) {
      set({orientation});
      writeSaved(get());
    }
  },

  //обновить список устройств
  //askPermission: true - запросить доступ, если названий устройств нет;
  //               'once' - только если доступ ещё ни разу не получали (как было раньше в чате)
  //возвращает {error} - ошибка доступа (список при этом может быть неполным)
  refreshDevices:(opts)=>{
    refreshChain=refreshChain.catch(()=>{}).then(()=>doRefresh(opts));
    return refreshChain;
  }
}));

let refreshChain=Promise.resolve();

const doRefresh=async ({askPermission=false}={})=>{
  if ((!hasMediaDevices()) || (!navigator.mediaDevices.enumerateDevices)) {
    useStoreMediaSettings.setState({devicesLoaded:true});
    return {error:new Error(tx('media.noDevicesApi'))};
  }
  let error=null,
      devices=[];
  const hasLabels=(list)=>list.some(d=>d.label!=='');
  try {
    devices=await enumerate();
    const needAsk=(askPermission==='once')?(localStorage.getItem(lsDevicesKey)===null):(askPermission===true);
    if ((!hasLabels(devices)) && (needAsk)) {
      await requestPermission();
      devices=await enumerate();
    }
  } catch (err) {
    error=err;
  }
  const verified=hasLabels(devices);
  if (verified) {
    try {
      localStorage.setItem(lsDevicesKey,JSON.stringify(devices));
    } catch (err) {}
  }
  else {
    //нет доступа - показываем список, полученный ранее
    const cached=readCachedDevices();
    if (cached.length>0) {
      devices=cached;
    }
  }
  const {res,idChanged}=withResolved({...useStoreMediaSettings.getState(),devices,devicesVerified:verified,devicesLoaded:true});
  useStoreMediaSettings.setState(res);
  if (idChanged) {
    writeSaved(res);
  }
  return {error};
}

//deviceId для getUserMedia: '' - устройство, выбранное в системе
export const getDeviceId=(kind)=>{
  const st=useStoreMediaSettings.getState();
  return (st[`${kind}Missing`])?'':(st[`${kind}DeviceId`] || '');
}

//браузер умеет выводить звук на выбранное устройство (setSinkId; нет, например, в Safari)
export const isAudioOutputSupported=()=>((typeof HTMLMediaElement!=='undefined') && ('setSinkId' in HTMLMediaElement.prototype));

//направить звук элемента <audio>/<video> или AudioContext на аудиовыход из настроек
//выход недоступен - звук остаётся на выбранном в системе
export const applyAudioOutput=async (el)=>{
  if ((!el) || (typeof el.setSinkId!=='function')) {
    return false;
  }
  const id=getDeviceId('audioOutput');
  if ((el.sinkId || '')===id) {
    return true;
  }
  try {
    await el.setSinkId(id);
    return true;
  } catch (err) {
    console.warn('[mediaSettings] не удалось вывести звук на выбранный аудиовыход, используется выбранный в системе',err);
    if (id) {
      try {
        await el.setSinkId('');
      } catch (err2) {}
    }
    return false;
  }
}

//источники звука вне документа (например, AudioContext сигнала вызова) - им тоже меняем выход при смене настроек
const outputTargets=new Set();

//назначить аудиовыход источнику звука вне документа и переназначать при смене настроек
//возвращает {ready - промис назначения выхода, release() - перестать следить}
export const trackAudioOutput=(target)=>{
  outputTargets.add(target);
  return {
    ready:applyAudioOutput(target),
    release:()=>{
      outputTargets.delete(target);
    }
  };
}

//включить/выключить вспышку на видеотреке камеры (если камера её поддерживает)
export const applyTorch=async (track,on)=>{
  if ((!track) || (track.kind!=='video') || (track.readyState!=='live') || (typeof track.getCapabilities!=='function')) {
    return false;
  }
  const caps=track.getCapabilities() || {};
  if (!caps.torch) {
    return false;
  }
  try {
    await track.applyConstraints({advanced:[{torch:!!on}]});
    return true;
  } catch (err) {
    console.warn('[mediaSettings] не удалось переключить вспышку',err);
    return false;
  }
}

//getUserMedia с учётом настроек (выбранные микрофон/камера, вспышка)
//audio/video: false - не нужен; true - нужен; object - дополнительные ограничения (разрешение, шумоподавление и т.д.)
//если выбранное устройство недоступно - повторный запрос с устройством, выбранным в системе
export const getUserMediaSettings=async ({audio=false,video=false}={})=>{
  const flash=useStoreMediaSettings.getState().flash;
  const build=(withIds)=>{
    const one=(kind,val)=>{
      if (!val) {
        return false;
      }
      const res={...((typeof val==='object')?val:{})};
      const id=(withIds)?getDeviceId(kind):'';
      if (id) {
        res.deviceId={exact:id};
      }
      else {
        delete res.deviceId;
      }
      if ((kind==='video') && (flash)) {
        res.advanced=[...(Array.isArray(res.advanced)?res.advanced:[]),{torch:true}];
      }
      return (Object.keys(res).length>0)?res:true;
    }
    return {audio:one('audio',audio),video:one('video',video)};
  }
  const constraints=build(true),
        usedIds=!!((constraints.audio?.deviceId) || (constraints.video?.deviceId));
  let stream;
  try {
    stream=await navigator.mediaDevices.getUserMedia(constraints);
  } catch (err) {
    if ((!usedIds) || (!['OverconstrainedError','NotFoundError','NotReadableError'].includes(err?.name))) {
      throw err;
    }
    console.warn('[mediaSettings] выбранное устройство недоступно, используется выбранное в системе',err);
    stream=await navigator.mediaDevices.getUserMedia(build(false));
    useStoreMediaSettings.getState().refreshDevices();
  }
  if ((video) && (flash)) {
    await applyTorch(stream.getVideoTracks()[0],true);
  }
  //доступ получен - теперь можно узнать названия устройств и проверить сохранённые
  if (!useStoreMediaSettings.getState().devicesVerified) {
    useStoreMediaSettings.getState().refreshDevices();
  }
  return stream;
}

//при открытии страницы - проверить сохранённые устройства (без запроса доступа),
//при подключении/отключении устройств - обновить список
if (hasMediaDevices()) {
  useStoreMediaSettings.getState().refreshDevices();
  if (typeof navigator.mediaDevices.addEventListener==='function') {
    navigator.mediaDevices.addEventListener('devicechange',()=>{
      useStoreMediaSettings.getState().refreshDevices();
    });
  }
}

//аудиовыход для всех <audio>/<video> на странице (собеседники в звонке, медиасообщения в чате):
//выход назначается при запуске воспроизведения (событие play ловим на документе в фазе перехвата)
//и переназначается уже существующим элементам, когда выход сменился в настройках или устройство отключили/подключили
if ((isAudioOutputSupported()) && (typeof document!=='undefined')) {
  document.addEventListener('play',(e)=>{
    if (e.target instanceof HTMLMediaElement) {
      applyAudioOutput(e.target);
    }
  },true);
}
let lastOutputId=getDeviceId('audioOutput');
useStoreMediaSettings.subscribe(()=>{
  const id=getDeviceId('audioOutput');
  if (id!==lastOutputId) {
    lastOutputId=id;
    if (typeof document!=='undefined') {
      document.querySelectorAll('audio,video').forEach((el)=>{
        applyAudioOutput(el);
      });
    }
    outputTargets.forEach((target)=>{
      applyAudioOutput(target);
    });
  }
});

export default useStoreMediaSettings;
