import React from 'react';
import AlertPlus from './AlertPlus';
import BootstrapInput from './BootstrapInput';
import Button from 'react-bootstrap/Button';
import {tx} from '../i18n.js';
import { FaSearchPlus } from "react-icons/fa";
import { FaSearchMinus } from "react-icons/fa";

class YandexMapEmbed extends React.Component {
  constructor(props) {
    super(props);
    this.setCurrentPosition = this.setCurrentPosition.bind(this);
    this.checkPosition = this.checkPosition.bind(this);
    this.state = {
      lat: ((props.hasOwnProperty('obj')) && (props.obj.hasOwnProperty('lat')))?props.obj.lat:null, 
      lon: ((props.hasOwnProperty('obj')) && (props.obj.hasOwnProperty('lon')))?props.obj.lon:null,
      zoom: ((props.hasOwnProperty('obj')) && (props.obj.hasOwnProperty('zoom')))?props.obj.zoom:16,
    };
    this.refAlertPlus = React.createRef();
    this.refInLat = React.createRef();
    this.refInLon = React.createRef();
    this.zoomInputId=`zoom_${Math.random().toString(36).slice(2,10)}`;
    if ((props.hasOwnProperty('obj')) && (props.obj.hasOwnProperty('isSetCurrentPosition')) && props.obj.isSetCurrentPosition) {
      this.setCurrentPosition();
    }
    this.inputsPosVis=((this.props.hasOwnProperty('obj')) && (this.props.obj.hasOwnProperty('inputsPosVis')) && (this.props.obj.inputsPosVis));
  }
  
  setCurrentPosition() {
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          this.setState({
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
          });
          this.refInLat.current?.setState({value:pos.coords.latitude});
          this.refInLon.current?.setState({value:pos.coords.longitude});
        },
        (err) => {
          console.error('Ошибка геолокации:', err);
          this.refAlertPlus.current?.handleShow(tx('map.noCoords'));
        },
        { enableHighAccuracy: true }
      );
    } else {
      this.refAlertPlus.current?.handleShow(tx('map.noGeo'));
    }
  }

  checkPosition() {
    const res=((this.refInLat.current.getCheckValidity(this.refInLat.current.state)) && (this.refInLon.current.getCheckValidity(this.refInLon.current.state)));
    return res;
  }

  render() {
    const Map=()=>{
      const lat=+this.state.lat,
            lon=+this.state.lon,
            zoom=Math.min(18,Math.max(0,Math.round(+this.state.zoom || 16)));
      if ((this.state.lon!==null) && (this.state.lat!==null) && (this.state.lon!=='') && (this.state.lat!=='')
          && (Number.isFinite(lat)) && (Number.isFinite(lon))
          && (lat>=-90) && (lat<=90) && (lon>=-180) && (lon<=180)) {
        const point=lat+','+lon;
        if (this.state.visiblePoint!==point) {
          return <div>
            <div>{tx('map.lat')} {lat}, {tx('map.lon')} {lon}</div>
            <Button type="button" onClick={()=>this.setState({visiblePoint:point})}>{tx('map.showExternal')}</Button>
          </div>;
        }
        return <a
                  href={`https://yandex.ru/maps/?pt=${lon},${lat},pm2rdl1&z=${zoom}&l=map`}
                  title={tx('map.openYandex')}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                >
                  <img
                    src={`https://static-maps.yandex.ru/1.x/?ll=${lon},${lat}&size=650,450&z=${zoom}&l=map&pt=${lon},${lat},pm2rdl`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                </a>
      }
      else {
        return null;
      }
    }
    const InputsPos=()=>{
      if (this.inputsPosVis) {
        return <div className='inputsPos'>
          <BootstrapInput
            ref={this.refInLat}
            obj={{
              label:tx('map.lat'),
              type:'number',
              min:-90,
              max:90,
              step:0.0000001,
              checkText:true,
              defaultValue:this.state.lat,
              required:true,              
              bootstrapInputContainerStyle:{display:'inline-block',verticalAlign: 'top'}
            }}
          />
          <BootstrapInput
            ref={this.refInLon}
            obj={{
              label:tx('map.lon'),
              type:'number',
              min:-180,
              max:180,
              step:0.0000001,
              checkText:true,
              defaultValue:this.state.lon,
              required:true,
              bootstrapInputContainerStyle:{display:'inline-block',verticalAlign: 'top'}
            }}
          />
          <div className='actions'>
            <Button 
              onClick={()=>{
                this.setCurrentPosition();
              }}            
            >
              {tx('map.update')}
            </Button>
            <Button 
              style={{marginTop:'0.1rem'}}
              onClick={()=>{
                if ((this.refInLat.current.getCheckValidity(this.refInLat.current.state)) && (this.refInLon.current.getCheckValidity(this.refInLon.current.state))) {
                  this.setState({
                    lat:this.refInLat.current.state.value,
                    lon:this.refInLon.current.state.value
                  })
                }
              }}            
            >
              {tx('map.apply')}
            </Button>
          </div>      
        </div>;      
      }
      else {
        return null;
      }
    }
    return (
      <div className='yandexMapRoot'>
        <AlertPlus ref={this.refAlertPlus}/>
        <InputsPos/>
        <div className='zoom' hidden={this.state.visiblePoint!==(+this.state.lat+','+(+this.state.lon))}>
          <input 
            type="range" 
            id={this.zoomInputId}
            name="zoom" 
            min="0" 
            max="18" 
            value={this.state.zoom} 
            step="1"
            onChange={(e)=>{
              this.setState({zoom:+e.target.value})
            }} 
          />
          <label htmlFor={this.zoomInputId}>{tx('map.zoom')}</label>
        </div>
        <Map/>  
      </div>
    );
  }
}

export default YandexMapEmbed;
