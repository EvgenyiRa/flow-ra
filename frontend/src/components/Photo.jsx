import React from 'react';
import AlertPlus from './AlertPlus';
import WinModal from './WinModal';
import ButtonGroup from 'react-bootstrap/ButtonGroup';
import Button from 'react-bootstrap/Button';

import { FaWindowClose } from "react-icons/fa";
import { FaRegCircle } from "react-icons/fa";
import { FcRotateCamera } from "react-icons/fc";
import { MdCropRotate } from "react-icons/md";
import { MdFlashOn } from "react-icons/md";
import { MdFlashOff } from "react-icons/md";
import {tx} from '../i18n.js';

//import {getParamForAPI,getParamDiff,getDiffTab} from '../system.js';
//import {apiStr} from '../ws.js';

/**
 * @extends React.Component
 * @classdesc React.Component для получения фото с камеры устройства
 * @property {object} state - состояния компонента
*/
class Photo extends React.Component {
  /**
   * @constructs
   * @param {object}  props - props компонента
   */
  constructor(props) {
    super(props);
    this.runCameraStream = this.runCameraStream.bind(this);
    this.updateOrientation = this.updateOrientation.bind(this);
    this.сonverter = this.сonverter.bind(this);    
    this.state = {
      refVideoSettings:{
        devices:[],
        selectedDeviceVideoId:null,
        selectedDeviceAudioId:null,
        orientation:'portrait',
        flash:false
      }      
    }
    this.refAlertPlus=React.createRef();
    this.refWinModal=React.createRef();    
    this.refCameraVideo=React.createRef();
    this.refInputPhoto=React.createRef();

    this.capabilities = {
        canTakePhoto: false,
        canSelectFromGallery: false,
        supportedTypes: []
    };    
    const input = document.createElement('input');
    input.type = 'file';    
    // Проверяем базовую поддержку
    if ('accept' in input) {          
      // Тестируем различные типы
      const testTypes = [
          'image/*',
          'image/jpeg', 
          'image/png',
          'image/webp',
          'image/heic',
          'image/heif'
      ];    
      testTypes.forEach(type => {
        try {
            input.accept = type;
            this.capabilities.supportedTypes.push(type);
        } catch (e) {
            // Тип не поддерживается
        }
      });    
      // Проверяем поддержку камеры
      if ('capture' in input) {
        this.capabilities.canTakePhoto = true;
      }    
      // Если поддерживается хотя бы один тип изображений,
      // значит можно выбирать из галереи
      this.capabilities.canSelectFromGallery = this.capabilities.supportedTypes.length > 0;
    }

    this.frameRate=24;
    this.constraintsAll={
      '480p':{
        portrait:{
          width: 480,
          height: 640,
          frameRate:this.frameRate
        },
        landscape:{
          width: 640,
          height: 480,
          frameRate:this.frameRate
        }  
      },        
      '720p':{
        portrait:{
          width: 720,
          height: 1280,
          frameRate:this.frameRate
        },
        landscape:{
          width: 1280,
          height: 720,
          frameRate:this.frameRate
        }  
      },
      '1080p':{
        portrait:{
          width: 1080,
          height: 1920,
          frameRate:this.frameRate
        },
        landscape:{
          width: 1920,
          height: 1080,
          frameRate:this.frameRate
        }  
      }
    }  
    /*this.mediaRecorder= useRef({...mediaRecorderDefState});*/      
  }

  async сonverter(blob,params={}) {
    //ссылка на исходное изображение - освобождается после конвертации (иначе blob оставался бы в памяти до перезагрузки)
    let imgUrl=null;
    const createImageFromBlob=async (blob)=> {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        imgUrl=URL.createObjectURL(blob);
        img.src = imgUrl;
      });
    }
  
    const resizeAndConvertToWebP=async (img, originalWidth, originalHeight)=> {
      // Рассчитываем новые размеры с сохранением пропорций
      const ratio = Math.min(
        params.maxWidth / originalWidth,
        params.maxHeight / originalHeight
      );
      
      const newWidth = Math.round(originalWidth * ratio);
      const newHeight = Math.round(originalHeight * ratio);
  
      // Создаем canvas для ресайза и конвертации
      const canvas = document.createElement('canvas');
      canvas.width = newWidth;
      canvas.height = newHeight;
      
      const ctx = canvas.getContext('2d');
      
      // Рисуем изображение с ресайзом
      ctx.drawImage(img, 0, 0, newWidth, newHeight);
      
      // Конвертируем в WebP
      return new Promise((resolve) => {
        canvas.toBlob(
          (webpBlob) => {
            console.log('Результат ресайза и конвертации:', {
              format: params.format,
              originalSize: blob.size,
              newSize: webpBlob.size,
              compression: `${((1 - webpBlob.size / blob.size) * 100).toFixed(1)}%`
            });
            resolve(webpBlob);
          },
          params.format,
          params.quality
        );
      });
    }
  
    const convertToWebPOnly=async (img)=> {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      
      return new Promise((resolve) => {
        canvas.toBlob(
          (webpBlob) => {
            console.log('Результат конвертации:', {
              format: params.format,
              originalSize: img.src.length,
              newSize: webpBlob.size
            });
            resolve(webpBlob);
          },
          params.format,
          params.quality
        );
      });
    }

    try {
      // Проверяем, является ли blob изображением
      if (!blob.type.startsWith('image/')) {
        console.log('Не изображение, возвращаем оригинал');
        return blob;
      }

      // Создаем изображение для получения метаданных
      const img = await createImageFromBlob(blob);
      const { width, height } = img;

      console.log('Исходное изображение:', {
        type: blob.type,
        size: blob.size,
        width,
        height
      });
      
      //определяем ориентацию
      var orientation='portrait';
      if (width>height) {
        orientation='landscape'  
      }
      const defConstraint='1080p';
      if (params?.isMaxSizePx===true) {
        if (typeof params?.maxWidth!=='number') {
          params.maxWidth=this.constraintsAll[defConstraint][orientation].width;
          params.maxHeight=this.constraintsAll[defConstraint][orientation].height;
        }
      }
      else {
        if (typeof params.constraint!=='string') {
          params.constraint=defConstraint;            
        }
        params.maxWidth=this.constraintsAll[params.constraint][orientation].width;
        params.maxHeight=this.constraintsAll[params.constraint][orientation].height;
      }

      // Проверяем нужен ли ресайз
      const needsResize = width > params.maxWidth || height > params.maxHeight;
      
      const defFormat='image/webp';
      if (typeof params?.format!=='string') {
        params.format=defFormat; 
      }

      const defQuality=1;
      if ((typeof params?.quality!=='number') || (!((params.quality>0) && (params.quality<=1)))) {
        params.quality=defQuality;
      }
      if (needsResize) {
        console.log(`Ресайз с ${width}x${height} до ${params.maxWidth}x${params.maxHeight}`);
        return await resizeAndConvertToWebP(img, width, height);
      } else if (blob.type !== params.format) {
        console.log('Только конвертация в '+params.format);
        return await convertToWebPOnly(img);
      } else {
        console.log('Возвращаем оригинал');
        return blob;
      }

    } catch (error) {
      console.error('Ошибка конвертации:', error);
      return blob; // Возвращаем оригинал при ошибке
    } finally {
      if (imgUrl!==null) {
        URL.revokeObjectURL(imgUrl);
      }
    }
  }

  updateOrientation() {
    const newState={...this.state.refVideoSettings};
    if (window.innerWidth > window.innerHeight) {
      newState.orientation='landscape';                   
    } else {
      newState.orientation='portrait';        
    }
    this.setState({refVideoSettings:newState});
  };
  
  componentDidMount() {

    // Получение списка устройств при монтировании компонента
    navigator.mediaDevices.enumerateDevices()
      .then(devices => {
        const videoInputDevices = devices.filter(device => ((device.kind === 'videoinput') && (device.deviceId!=='default'))),
              audioInputDevices = devices.filter(device => ((device.kind === 'audioinput') && (device.deviceId!=='default')));
        const newVideoSettings={...this.state.refVideoSettings};
        newVideoSettings.devices=devices;
        if (videoInputDevices.length > 0) {
          newVideoSettings.selectedDeviceVideoId=videoInputDevices[0].deviceId;
        }
        if (audioInputDevices.length > 0) {
          newVideoSettings.selectedDeviceAudioId=audioInputDevices[0].deviceId;
        }
        this.setState({refVideoSettings:newVideoSettings});
      })
      .catch(error => {
        console.error('Ошибка при перечислении устройств:', error);
      });

    // Определение начальной ориентации
    this.updateOrientation();

    // Добавление слушателя изменений ориентации
    window.addEventListener('resize', this.updateOrientation);
    window.addEventListener('orientationchange', this.updateOrientation);

    if (!!this.props?.obj?.componentDidMount) {
      this.props.obj.componentDidMount(this);
    }
  }

  componentDidUpdate(prevProps, prevState, snapshot) {
    if (!!this.props?.obj?.componentDidUpdate) {
      this.props.obj.componentDidUpdate(this,prevProps, prevState, snapshot);
    }
  }

  componentWillUnmount() {
    window.removeEventListener('resize', this.updateOrientation);
    window.removeEventListener('orientationchange', this.updateOrientation);
    //окно/форму закрыли с включённой камерой - камеру выключаем
    this._unmounted=true;
    this.stopCameraStream();
    if (!!this.props?.obj?.componentWillUnmount) {
      this.props.obj.componentWillUnmount(this);
    }
  }

  async runCameraStream(flashIn) {
    flashIn=(flashIn===true);
    if (this.capabilities.canTakePhoto) {
      this.refInputPhoto.current.click();
    }
    else {
      if (this.state.refVideoSettings.selectedDeviceVideoId===null) {
        this.refInputPhoto.current.click();  
      }
      else {
        this.refWinModal.current.setState({
          modalShow:true,
          size:'sm',
          header:tx('photo.source'),
          nextButtonDisplay:'none',
          bodyStyle:{margin:'auto'},
          body:<ButtonGroup vertical>
                <Button
                  onClick={()=>{
                    this.refInputPhoto.current.click();
                    this.refWinModal.current.setDefState();  
                  }}
                >{tx('photo.files')}</Button>
                <Button
                  onClick={async ()=>{
                    this.refWinModal.current.setDefState();
                    const camBlock=this.refCameraVideo.current.closest('div.cameraBlock');
                    camBlock.style.display='flex';
                    const constraintsV=this.constraintsAll['1080p'][this.state.refVideoSettings.orientation];
                    //alert(JSON.stringify(constraintsV));        
                    const constraints={
                      video: {
                        deviceId: this.state.refVideoSettings.selectedDeviceVideoId ? { exact: this.state.refVideoSettings.selectedDeviceVideoId } : undefined,
                        width: { ideal: constraintsV.width },
                        height: { ideal: constraintsV.height },
                        /*width: { exact: constraintsV.width },
                        height: { exact: constraintsV.height },*/
                        frameRate: { ideal: constraintsV.frameRate },
                        advanced: [
                          { torch: flashIn }
                        ]
                      },
                      audio:false  
                    }            
                    //предыдущий поток (если остался) освобождаем до запроса нового
                    this.stopCameraStream();
                    try {
                      const stream = await navigator.mediaDevices.getUserMedia(constraints);
                      if ((this._unmounted) || (!this.refCameraVideo.current)) {
                        //компонент закрыли, пока запрашивался доступ к камере
                        stream.getTracks().forEach(track => track.stop());
                        return;
                      }
                      this.cameraStream=stream;
                      this.refCameraVideo.current.srcObject = stream;
                    } catch (err) {
                      console.log(err);
                      if (!this._unmounted) {
                        this.refAlertPlus.current.handleShow(tx('photo.cameraFailed'));
                      }
                    }
                  }}
                >{tx('photo.take')}</Button>
            </ButtonGroup>
        });
      }
    }
  }

  //остановить поток камеры (если камера не открылась - потока нет)
  stopCameraStream() {
    const video=this.refCameraVideo.current;
    for (const stream of [this.cameraStream,video?.srcObject]) {
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
    }
    this.cameraStream=null;
    if (video) {
      video.srcObject = null;
    }
  }

  closeCamera() {
    if (!this.capabilities.canTakePhoto) {
      const camBlock=this.refCameraVideo.current?.closest('div.cameraBlock');
      if (camBlock) {
        camBlock.style.display='none';
      }
      this.stopCameraStream();
    }
  }

  render() {
    return (
      <div class="cameraBlock">
        <AlertPlus ref={this.refAlertPlus}/>
        <WinModal ref={this.refWinModal}/>
        <input 
          ref={this.refInputPhoto}
          type='file' 
          accept={this.capabilities.supportedTypes.join(',')} 
          onChange={(e)=>{
            const files = e.target.files;    
            if ((files.length > 0) && (this.state.hasOwnProperty('promiseSave'))) {
              if (this.props?.obj?.stateLoadObj?.current!==null) {
                this.props.obj.stateLoadObj.current.handleShow();
              }                    
              this.state.promiseSave(files[0],this).then((res)=>{                        
                if (this.props.obj?.stateLoadObj?.current!==null) {
                  this.props.obj.stateLoadObj.current.handleHide();
                }
              });
            }
            else if (!this.state.hasOwnProperty('promiseSave')) {
              this.refAlertPlus.current.handleShow(tx('photo.noSave'));
            } 
          }}
        />
        <div class="camera">
          <div class="actions">
            <a 
              title={tx('photo.closeWin')}
              style={{marginLeft:'0.3rem'}}
              onClick={()=>{
                this.closeCamera();      
              }}
            >
              <FaWindowClose size="28"/>
            </a>  
          </div>  
          <video 
            ref={this.refCameraVideo} 
            autoPlay={true} 
            playsinline
            style={{maxWidth:'100%',display:'inline-block'}}
          />
          <div className="rec-indicator-block">
            <a 
              className="flash"
              title={tx('photo.flashMode')}
              onClick={(e)=>{
                const newVideoSettings={...this.state.refVideoSettings};
                newVideoSettings.flash=!newVideoSettings.flash;                          
                const aF=e.target.closest('a'),
                      svgs=aF.querySelectorAll('svg');
                if (newVideoSettings.flash) {
                  svgs[0].style.display='none';
                  svgs[1].style.display='inline-block';
                }
                else {
                  svgs[0].style.display='inline-block';
                  svgs[1].style.display='none';  
                }
                this.setState({refVideoSettings:newVideoSettings});      
              }}
            >
              <MdFlashOn id="flashOn" size="33" style={{display:(this.state.refVideoSettings.flash)?'none':'inline-block'}}/>
              <MdFlashOff id="flashOff" size="33" style={{display:(!this.state.refVideoSettings.flash)?'none':'inline-block'}}/>
            </a>                      
            <a 
              className="photoRun"
              title={tx('photo.take')}
              onClick={async ()=>{
                const setPhoto=()=>{
                  const video = this.refCameraVideo.current;
                  if ((this._unmounted) || (!video)) {
                    //компонент закрыт, пока перезапускалась камера со вспышкой
                    return;
                  }
                  // Создаём временный canvas с размерами видеопотока
                  const canvas = document.createElement('canvas');
                  canvas.width = video.videoWidth;
                  canvas.height = video.videoHeight;
                  const ctx = canvas.getContext('2d');
                  // Рисуем текущий кадр с видео
                  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                  // Получаем Blob
                  canvas.toBlob((blob) => {
                    if (blob) {
                      if (this.state.hasOwnProperty('promiseSave')) {
                        if ((typeof this.props?.obj?.stateLoadObj?.current==='object') && (this.props.obj.stateLoadObj.current!==null)) {
                          this.props.obj.stateLoadObj.current.handleShow();
                        }                    
                        this.state.promiseSave(blob,this).then((res)=>{                        
                          if (this.props.obj?.stateLoadObj?.current!==null) {
                            this.props.obj.stateLoadObj.current.handleHide();
                          }
                          if (res) {
                            this.closeCamera();
                          }
                        });
                      }
                      else {
                        this.refAlertPlus.current.handleShow(tx('photo.noSave'));
                      }
                      //alert('good!')
                      /*const newRows=refTabFiles.current.state.rows;
                      const timestamp = new Date().getTime();
                      const fileName = `img_${timestamp}.png`;
                      // Создаём новый файл с корректным именем
                      const renamedFile = new File([blob], fileName, { type: blob.type });
                      newRows.push({
                        num:newRows.length+1,
                        file:renamedFile,
                        name:renamedFile.name,
                        originName:renamedFile.name
                      }) 
                      closeCamera();                   
                      refTabFiles.current.setState(
                        {rows:newRows},
                        ()=>{
                          filterBlobsImgs();                                    
                        }
                      );*/
                    }
                  }, 'image/png');
                }
                if (this.state.refVideoSettings.flash) {
                  this.closeCamera();
                  await this.runCameraStream(true);
                  setTimeout(()=>{
                    setPhoto();
                  },500);
                }
                else {
                  setPhoto();
                }                          
              }}
            >
              <FaRegCircle size="33"/>
            </a>                      
            <a
              className='cameraRefresh'
              title={tx('photo.switchCamera')}
              onClick={(e)=>{
                const newVideoSettings={...this.state.refVideoSettings},
                      selectedDeviceVideoIdOld=newVideoSettings.selectedDeviceVideoId;
                let i=0;
                const videoDevices=[];
                for (const el of newVideoSettings.devices) {
                  if ((el.deviceId!=='default') && (el.kind==='videoinput')) {
                    videoDevices.push(el.deviceId);
                    if (el.deviceId===newVideoSettings.selectedDeviceVideoId) {
                      i=(videoDevices.length-1);
                    }
                  }
                }
                if (videoDevices.length>(i+1)) {
                  newVideoSettings.selectedDeviceVideoId=videoDevices[i+1];  
                }
                else {
                  newVideoSettings.selectedDeviceVideoId=videoDevices[0];  
                }
                this.setState(
                  {refVideoSettings:newVideoSettings},
                  ()=>{
                    if (selectedDeviceVideoIdOld!==newVideoSettings.selectedDeviceVideoId) {
                      this.closeCamera();
                      this.runCameraStream(false);
                    }
                  }
                );
              }}
            >
              <FcRotateCamera size="41"/>
            </a>
            <a 
              className='cameraRotate'
              title={tx('photo.rotate')}
              style={{marginLeft:'0.3rem'}}
              onClick={()=>{
                this.closeCamera();
                const newState={...this.state.refVideoSettings};
                if (newState.orientation==='portrait') {
                  newState.orientation='landscape';  
                }
                else {
                  newState.orientation='portrait';
                }
                this.setState(
                  {refVideoSettings:newState},
                  ()=>{
                    this.runCameraStream(false);
                  }
                )                      
              }}
            >
              <MdCropRotate size="33"/>
            </a>                                            
          </div>
        </div> 
      </div>
    )
  }
}

export default Photo;
