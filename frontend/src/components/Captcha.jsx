import React from 'react';
import { BiRefresh } from 'react-icons/bi';

import {getDataServer} from '../system.js';
import {tx,txs} from '../i18n.js';
import $ from 'jquery';
import {decode} from 'msgpackr';

/**
 * @extends React.Component
 * @classdesc React.Component капчи
 * @property {object} state - состояния компонента
 */
class Captcha extends React.Component {
  /**
   * @constructs
   */
  constructor(props) {
    super(props);
    //console.log('props',props);
    this.state = {
      data:false,
      key:null,
      type:false,
      styleBiRefresh:{},
      styleDivCaptcha:{},
      value:'',
      err:'',
      inputStyle:(props?.obj?.hasOwnProperty('inputStyle'))?this.props.obj.inputStyle:{}
    };
    this.handleGen = this.handleGen.bind(this);
    this.checkValue = this.checkValue.bind(this);    
    this.existObj=(typeof this.props['obj']==='object');
    this.inRef = React.createRef();
  }

  handleGen() {
    return new Promise((resolve, reject)=>{   
      const thisV=this;
      var url=`${getDataServer()}/auth/get_captcha`
      $.ajax({
        type: "POST",
        url,
        data: JSON.stringify({key:thisV.state.key}),
        dataType: "binary",
        processData: false, // this one does not seem to do anything ?
        xhrFields: { responseType: "arraybuffer" }, // Ждём бинарный ответ
        success: function(data) {
          //console.log(typeof data);//rr
          if (typeof data==='object') {
            try {
              var resObj=decode(new Uint8Array(data));
              if ((typeof resObj==='object') && (resObj.hasOwnProperty('data'))) {
                thisV.setState({data:resObj.data,key:resObj.key,type:resObj.type,err:''});
                resolve(true);
              }
              else if (resObj.hasOwnProperty('err')) {
                thisV.setState({err:resObj.err});
                resolve(false);
              }
            } catch (e) {
              console.log(e);
              resolve(false);  
            }
          }
        },
        error: function(xhr, status, error) {
          resolve(false);
          console.log('Err getCaptcha',xhr, status, error);
        }
      });
    });
  }

  async checkValue() {
    var res='';                
    if (!this.inRef.current.checkValidity()) {
      const txt={
        valueMissing: tx('input.required'),
        patternMismatch: tx('captcha.pattern'),
        tooLong: tx('input.tooLong',{v:'5'}),
        tooShort: tx('input.tooShort',{v:'1'}),
        badInput: tx('input.badInput')
      }
      for (const key in this.inRef.current.validity) {
        if (this.inRef.current.validity[key]===true) {
          var thisTxt=txt[key];
          res+=thisTxt+'; '
        }
      }
      res=res.slice(0, -2);
    }
    var url=`${getDataServer()}/auth/gen`;
    var check=tx('captcha.checkFailed');
    if ((res==='') && (this.state.data!==false) && (this.state.key!==null)) {      
      try {
        const data=await $.ajax({
          type: "POST",
          url,
          data: JSON.stringify({
            funcName:'checkCaptcha',
            captcha:this.state.value,
            captchaKey:this.state.key
          }),
          dataType: "binary",
          processData: false, // this one does not seem to do anything ?
          xhrFields: { responseType: "arraybuffer" }, // Ждём бинарный ответ        
        });
        if (typeof data==='object') {
          var resObj=decode(new Uint8Array(data));
          if ((typeof resObj==='object') && (resObj.hasOwnProperty('captchaRes'))) {
            if (resObj.captchaRes===1) {
              check='';
            }
            else {
              check=tx('captcha.wrong');  
            }
          }
        }  
      } catch (e) {
        console.log(e);
      }      
      if (check!=='')
        res+=check;
    }    
    this.setState({err:res});
    return (res==='');  
  }  
  
  async componentDidMount() {
    const resHG=await this.handleGen();
    if ((this.existObj) && (!!this.props.obj.componentDidMount)) {
      this.props.obj.componentDidMount(resHG,this);
    }
  }

  componentDidUpdate(prevProps, prevState, snapshot) {
    if ((this.existObj) && (!!this.props.obj.componentDidUpdate)) {
      this.props.obj.componentDidUpdate(this,prevProps, prevState, snapshot);
    }
  }

  render() {
    if (this.state.data!==false) {
      return (
        <div className="captcha-block">
          <div 
            htmlFor="captcha" 
            className="icon-user captcha" 
            dangerouslySetInnerHTML={{ __html: this.state.data }}
            title={tx('captcha.enterCode')}
            style={this.state.styleDivCaptcha}
          />
          <BiRefresh 
            className='captcha-upd' 
            title={tx('captcha.refresh')}
            onClick={()=>{
              this.handleGen();
              if ((this.existObj) && (!!this.props.obj.captchaRefreshAfter)) {
                this.props.obj.captchaRefreshAfter()
              }  
            }}
            style={this.state.styleRefresh}
          />
          <label for="captcha" class="labelForInputBC">{tx('captcha.label')}</label>
          <input
            ref={this.inRef}
            id="captcha" 
            type='text'
            style={this.state.inputStyle}
            pattern="[a-zA-Z0-9\-]{1,6}" 
            minLength="1" 
            maxLength="6"
            required="required"
            value={this.state.value}
            placeholder={(this.state.type===1)?tx('captcha.text'):tx('captcha.solution')}
            onChange={(e)=>{
              var newVal='';
              if (typeof e.target.value==='string') {
                newVal=e.target.value.trim();
              }
              this.setState({value:newVal});
            }}
            onBlur={(e)=>{
              this.checkValue();
            }}
          />
          {(this.state.err!=='')?
           <div className='err'>{txs(this.state.err)}</div> 
           :null          
          }
        </div>
      );
    }
    else {
      return null;
    }
  }
}

export default Captcha;
