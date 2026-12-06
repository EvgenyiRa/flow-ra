import React from 'react';
import MultiselectAPI from './MultiselectAPI.js';
import {apiStr,setCam,leaveCam,delCam} from '../ws.js';

class CamEsp32 extends React.Component {
  constructor(props) {
      super(props);
      //console.log('props',props);
      //this.handleShow = this.handleShow.bind(this);
      this.state = {
        camId:-888,
        remoteStreams:{},
        consumers:{}
      };
      this.multiselectCams={
        stateLoadObj:this.props.obj.stateLoadObj,
        label:'Камера',
        apiMethod:'getCamOut',
        id:"selectCam",
        multiple:false,
        handleChange:async (option, checked, thisV)=>{
          //await setCam(this.refRemoteVideo.current,thisV.state.checkedOptions);
          this.state.camId=thisV.state.checkedOptions;
        }
      };
  }

  componentWillUnmount() {
    //delCam(this);
    //выход из комнаты: закрываются consumers и транспорт, сервер освобождает ресурсы
    leaveCam(this);
  }

  componentDidMount() {
    setCam(this);
  }

  render() {
    const RemoteVideo=()=>{
      const res=[];
      for (const key in this.state.remoteStreams) {
        const rsOne=this.state.remoteStreams[key];
        res.push(
          <div style={{width:'30%',height:'auto',position:'relative',display:'inline-block'}}>
            {/*ref вызывается с null при удалении элемента*/}
            <video id={key} ref={video => { if (video) { video.srcObject = rsOne.stream } }} autoPlay={true} playsinline controls style={{width:'100%',height:'100%'}}></video>
          </div>
        );
      }
      return res;
    }
    return (
      <div className='rootVC'>
        <MultiselectAPI
          obj={this.multiselectCams}
        />
        <RemoteVideo/>
      </div>
    );
  }
}

export default CamEsp32;
