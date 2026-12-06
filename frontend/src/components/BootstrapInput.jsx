import React from 'react';
import FormControl from 'react-bootstrap/FormControl';
import { ImEye } from 'react-icons/im';
import { ImEyeBlocked } from 'react-icons/im';
import {checkEmailSys} from '../system.js';
import {tx,txs} from '../i18n.js';

class BootstrapInput extends React.Component {
  constructor(props) {
    super(props);
    this.inRef = React.createRef();
    this.checkRequired = this.checkRequired.bind(this);
    this.getCheckValidity = this.getCheckValidity.bind(this);
    this.checkValue = this.checkValue.bind(this);
    this.state = {
      value:(!!this.props.obj.defaultValue)?this.props.obj.defaultValue:undefined,
      invalidText:(!!this.props.obj.invalidText)?this.props.obj.invalidText:'',
      type:(!!this.props.obj.type)?this.props.obj.type:'text',
      placeholder:(!!this.props.obj.placeholder)?this.props.obj.placeholder:tx('input.placeholder'),
      readOnly:(typeof this.props.obj.readOnly==='boolean')?this.props.obj.readOnly:false,
      disabled:(typeof this.props.obj.disabled==='boolean')?this.props.obj.disabled:false,
      required:(typeof this.props.obj.required==='boolean')?this.props.obj.required:false,
      as:(typeof this.props.obj.as==='string')?this.props.obj.as:'input',
      rows:(typeof this.props.obj.rows==='number')?this.props.obj.rows:undefined,
      cols:(typeof this.props.obj.cols==='number')?this.props.obj.cols:undefined,
      maxlength:(typeof this.props.obj.maxlength==='number')?this.props.obj.maxlength:undefined,
      minlength:(typeof this.props.obj.minlength==='number')?this.props.obj.minlength:undefined,
      max:(typeof this.props.obj.max==='number')?this.props.obj.max:undefined,
      min:(typeof this.props.obj.min==='number')?this.props.obj.min:undefined,
      step:(typeof this.props.obj.step==='number')?this.props.obj.step:1,
      pattern:(!!this.props.obj.pattern)?this.props.obj.pattern:undefined,
      patternCustom:(!!this.props.obj.patternCustom)?this.props.obj.patternCustom:undefined,      
      patternTxt:(typeof this.props.obj.patternTxt==='string')?this.props.obj.patternTxt:undefined,
      style:(!!this.props.obj.style)?this.props.obj.style:{}
    };
    this.eyeVis=(typeof this.props.obj.eyeVis==='boolean')?this.props.obj.eyeVis:false;
    this.style=null;
    if (this.eyeVis) {
      this.state.style={...this.state.style,...{display:'inline-block'}}; 
    }    
  }

  checkValidityTxt(inputValidity) {
    const txt={
      valueMissing: (typeof this.props.obj.checkText==='string')?this.props.obj.checkText:tx('input.required'),
      typeMismatch: tx('input.typeMismatch',{v:String(this.state.type)}),
      patternMismatch: tx('input.patternMismatch',{v:String(this.state.pattern)}),
      tooLong: tx('input.tooLong',{v:String(this.state.maxlength)}),
      tooShort: tx('input.tooShort',{v:String(this.state.minlength)}),
      rangeUnderflow: tx('input.rangeUnderflow',{v:String(this.state.min)}),
      rangeOverflow: tx('input.rangeOverflow',{v:String(this.state.max)}),
      stepMismatch: tx('input.stepMismatch',{v:String(this.state.step)}),
      badInput: tx('input.badInput')
    }
    let res='';    
    if (!!this.props.obj.checkValidityTxt) {
      res=this.props.obj.checkValidityTxt(txt,this);
    }
    else {
      for (const key in inputValidity) {
        if (inputValidity[key]===true) {
          let thisText=txt[key];
          if ((key==='patternMismatch') && (typeof this.state.patternTxt==='string')) {
            thisText=this.state.patternTxt;
          }  
          res+=thisText+'; '
        }
      }
      res=res.slice(0, -2);
    }
    return res;
  }

  checkRequired() {
    const prOk=((!!this.inRef.current) && (this.inRef.current.checkValidity()));    
    if ((!prOk) & (this.state.invalidText==='')) {
      this.setState({invalidText:this.checkValidityTxt(this.inRef.current.validity)});
    }
    else if ((prOk) & (this.state.isInvalid!=='')) {
      this.setState({invalidText:''});
    }
    return prOk;
  }

  componentDidMount() {
      if (!!this.props.obj.componentDidMount) {
          this.props.obj.componentDidMount(this)
      }
  }

  componentDidUpdate(prevProps, prevState, snapshot) {
      if (!!this.props.obj.componentDidUpdate) {
          this.props.obj.componentDidUpdate(this,prevProps, prevState, snapshot);
      }
  }

  getCheckValidity(newState,isBlur) {
    if (isBlur!==true) {
      isBlur=false;  
    }
    var isOk=true,
        typeVal=typeof newState.value;
    if ((typeof this.props.obj.checkText==='string') || ((typeof this.props.obj.checkText==='boolean') && (this.props.obj.checkText===true))) {
      newState.invalidText='';
      if ((!!!this.inRef.current) || (!this.inRef.current.checkValidity())) {
        newState.invalidText=this.checkValidityTxt(this.inRef.current.validity);
        isOk=false;                          
      }
      else if ((typeVal==='string') && (newState.value!=='')) {
        if (this.state.type==='email') {
          isOk=checkEmailSys(newState.value);
          if (!isOk)
            newState.invalidText=tx('input.badEmail')
        }
        else if (this.state.patternCustom!==undefined) {
          isOk=this.state.patternCustom.test(newState.value);
          if (!isOk) {
            newState.invalidText=tx('input.patternMismatch',{v:String(this.state.patternCustom)});
            if (this.state.patternTxt!==undefined) {
              newState.invalidText=this.state.patternTxt;  
            }
          }
        }
      }
    };
    if (this.props.obj.hasOwnProperty('afterCheckValidity')) {
      this.props.obj.afterCheckValidity(isOk,this,newState,isBlur);    
    }
    return isOk;
  }

  checkValue(newState) {
    if (typeof newState!=='object') {
      newState={value:this.state.value}  
    }
    var resCheck=this.getCheckValidity(newState);
    this.setState(
      newState,
      async ()=>{
        if (this.props.obj.hasOwnProperty('afterChange')) {
          await this.props.obj.afterChange(this)  
        }
      }
    );
    return resCheck;
  }

  render() {
    const Eye=()=>{
      const style={
        cursor:'pointer',
        display:'inline-block',
        marginLeft:'0.1rem',
        width:'2rem',
        height:'auto'
      }
      if (this.eyeVis) {
        return (this.state.type==='password')?
                <ImEye
                  onClick={()=>{
                    this.setState({type:'text'})
                  }}
                  title={tx('input.showChars')}
                  style={style}
                />:
                <ImEyeBlocked
                  onClick={()=>{
                    this.setState({type:'password'})
                  }}
                  title={tx('input.hideChars')}
                  style={style}
                />;
      }
      else {
        return null;
      }
    }
    this.state.isInvalid=(this.state.invalidText!=='');

    return (
      <div className="bootstrapInputContainer" style={this.props.obj.bootstrapInputContainerStyle}>
        <label htmlFor="basic-url" className="labelBeforeBootstrapInput">{this.props.obj.label}</label>
        <FormControl
          ref={this.inRef}
          as={this.state.as}
          rows={this.state.rows}
          cols={this.state.cols}
          placeholder={this.state.placeholder}
          aria-label={this.state.placeholder}
          aria-describedby="basic-addon2"
          id={this.props.obj.id}
          name={this.props.obj.name}
          autoComplete={this.props.obj.autoComplete}
          type={this.state.type}
          style={this.state.style}
          defaultValue={this.props.obj.defaultValue}
          value={this.state.value}
          isValid={false}
          isInvalid={this.state.isInvalid}
          readOnly={this.state.readOnly}
          required={this.state.required}
          disabled={this.state.disabled}
          maxlength={this.state.maxlength}
          minlength={this.state.minlength}
          max={this.state.max}
          min={this.state.min}
          step={this.state.step}
          pattern={this.state.pattern}
          onChange={(event) => {
            if (!!this.props.obj.onChange) {
              this.props.obj.onChange(event,this);
            }
            else {
              let newVal=event.target.value;
              if ((this.state.type==='number') && (typeof newVal!=='undefined') && (newVal!=='-')) {
                newVal=parseFloat(newVal);  
              }
              const newState={value:newVal};
              this.getCheckValidity(newState);
              this.setState(
                newState,
                async ()=>{
                  if (this.props.obj.hasOwnProperty('afterChange')) {
                    await this.props.obj.afterChange(this)  
                  }
                  if ((!!this.props.obj.parChealdID) & (!!this.props.obj.setParamGroup) & (!!this.props.obj.paramGroup)) {
                    let newObj = { ...this.props.obj.paramGroup };
                    newObj[this.props.obj.parChealdID]=event.target.value;
                    this.props.obj.setParamGroup(newObj);
                  }
                }
              );              
            }
          }}
          onBlur={(event) => {
            let newVal=this.state.value;
            if (typeof newVal==='string') {
              newVal=newVal.trim();
            }  
            this.setState(
              {value:newVal},
              ()=>{                                            
                if (!!this.props.obj.onBlur) {
                  this.props.obj.onBlur(event,this);
                }
                else {
                  const newState={value:newVal};
                  this.getCheckValidity(newState,true);
                  if (newState.hasOwnProperty('invalidText')) {
                    this.setState(
                      newState,
                      ()=>{
                        if (this.props.obj.hasOwnProperty('afterBlur')) {
                          this.props.obj.afterBlur(this)  
                        }
                      }
                    );
                  }
                }
              }
            );
          }}
          onKeyDown={(event) => {
            if (!!this.props.obj.onKeyDown) {
              this.props.obj.onKeyDown(event,this);
            }
          }}
          onKeyPress={(event) => {
            if (!!this.props.obj.onKeyPress) {
                this.props.obj.onKeyPress(event,this);
            }
          }}
        />
        <Eye/>
        <FormControl.Feedback type="invalid">
            {txs(this.state.invalidText)}
        </FormControl.Feedback>
      </div>
    );
  }
}

export default BootstrapInput;
