import React from 'react';
import Multiselect from 'react-bootstrap-multiselect';
import 'react-bootstrap-multiselect/css/bootstrap-multiselect.css';
import {tx} from '../i18n.js';

class MultiselectBoot extends React.Component {
  constructor(props) {
      super(props);
      this.handleDropdownHidden = this.handleDropdownHidden.bind(this);
      this.handleChange = this.handleChange.bind(this);
      this.handleSelectAll = this.handleSelectAll.bind(this);
      this.handleDeselectAll = this.handleDeselectAll.bind(this);
      this.handleSetCheckeds = this.handleSetCheckeds.bind(this);
      this.multiple=(typeof props.obj?.multiple==='boolean')?props.obj.multiple:false;
      const optionsInit=(Array.isArray(props.obj?.options))?props.obj.options.map((el)=>({...el})):[];
      let selectOptions;
      const isDefSel=(!this.multiple)?(typeof props.obj['defSelect']!=='undefined'):Array.isArray(props.obj['defSelect']);
      if (!this.multiple) {
        selectOptions=(isDefSel)?props.obj['defSelect']:optionsInit[0]?.value;
        if (!isDefSel) {
          for (var i = 0; i < optionsInit.length; i++) {          
            if (optionsInit[i].selected) {
              selectOptions=optionsInit[i].value;
              break;
            }
          }
        }
        else {
          for (const item of optionsInit) {
            if (selectOptions===item.value) {
              item.selected=true;
              break;  
            }  
          }
        }
      }
      else {
        selectOptions=(isDefSel)?[...props.obj['defSelect']]:[];
        if (!isDefSel) {
          for (var i = 0; i < optionsInit.length; i++) {
            if (optionsInit[i].selected) {
              selectOptions.push(optionsInit[i].value);
            }
          }
        }
        else {
          for (const item of optionsInit) {
            if (selectOptions.indexOf(item.value)>-1) {
              item.selected=true;  
            }  
          }  
        }
      }
      this.typeValue=typeof optionsInit[0]?.value;

      this.state = {
        options: optionsInit,
        checkedOptions: selectOptions
      }
      this.type=this.typeValue;
      if ((!!this.props.obj.paramGroup) & (!!this.props.obj.setParamGroup)) {
        let newObj = { ...this.props.obj.paramGroup };
        newObj[this.props.obj.parChealdID]=this.state.checkedOptions;
        this.props.obj.setParamGroup(newObj);
      }
  }

  handleChange(option, checked) {
    const optionValue=(this.typeValue==='number')?+option[0].value:option[0].value,
          checkedOptionsOld=this.state.checkedOptions;
    if (checked) {
      if (!this.multiple) {
        this.state.checkedOptions=optionValue;
        //для единичного выбора обрабатываем изменение параметров формы здесь
        if ((!!this.props.obj.parChealdID) & (!!this.props.obj.setParamGroup) & (!!this.props.obj.paramGroup)) {
            let newObj = { ...this.props.obj.paramGroup };
            newObj[this.props.obj.parChealdID]=optionValue;
            this.props.obj.setParamGroup(newObj);
        }
      }
      else {
         if (this.state.checkedOptions===undefined) {
            this.state.checkedOptions=[optionValue];
         }
         else {
           this.state.checkedOptions=[...this.state.checkedOptions, optionValue];
        }
      }
    }
    else {
      if (this.multiple) {
        this.state.checkedOptions=this.state.checkedOptions.filter(x => x !== optionValue);
      }
    }
    if (!!this.props.obj.handleChange) {
      this.props.obj.handleChange(option, checked, this, checkedOptionsOld);
    }
  }

  handleSetCheckeds(value) {
    const newOptions=this.state.options.map((el)=>({...el}));
    let nextChecked=value;
    if (!this.multiple) {
      newOptions.forEach((item, i) => {
          delete newOptions[i].selected;
          if (item.value===value) {
              newOptions[i].selected=true;
          }
      });
    }
    else {
      const vals=(Array.isArray(value))?[...value]:[],
            valSet=new Set(vals);
      nextChecked=vals;
      newOptions.forEach((item, i) => {
          delete newOptions[i].selected;
          if (valSet.has(item.value)) {
            newOptions[i].selected=true;
          }
      });
    }
    this.setState({
      options:newOptions,
      checkedOptions:nextChecked
    });
    if ((!!this.props.obj.paramGroup) & (!!this.props.obj.setParamGroup)) {
      let newObj = { ...this.props.obj.paramGroup };
      newObj[this.props.obj.parChealdID]=nextChecked;
      this.props.obj.setParamGroup(newObj);
    }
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

  handleDropdownHidden() {
    if ((!!this.state.checkedOptions) & (this.multiple)) {
      //запоминаем выбранное при скрытии списка выбора только для множественного выбора,
      //для единичного выбора событие срабатывает до события handleChange, поэтому для него здесь изменять параметры формы не своевременно
      if ((!!this.props.obj.parChealdID) & (!!this.props.obj.setParamGroup) & (!!this.props.obj.paramGroup)) {
          let newObj = { ...this.props.obj.paramGroup };
          newObj[this.props.obj.parChealdID]=this.state.checkedOptions;
          this.props.obj.setParamGroup(newObj);
      }
    }
    if (!!this.props.obj.handleDropdownHidden) {
      this.props.obj.handleDropdownHidden(this);
    }
  }

  handleSelectAll() {
    this.state.checkedOptions=this.state.options.map(item=>item.value);
    if (!!this.props.obj.handleChangeAll) {
      this.props.obj.handleChangeAll(this.state.checkedOptions, this);
    }
  }

  handleDeselectAll() {
    this.state.checkedOptions=[];
    if (!!this.props.obj.handleChangeAll) {
      this.props.obj.handleChangeAll(this.state.checkedOptions, this);
    }
  }

  render() {
    return (
      <div className="bootstrapMultiselectContainer" id={this.props.obj.divID}>
        <label className="labelForBootstrapMultiselect">{ this.props.obj.label }</label>
        <Multiselect
          data={this.state.options}
          includeSelectAllOption={true}
          enableFiltering={true}
          enableCaseInsensitiveFiltering={true}
          templates= {{filterClearBtn: '<span class="input-group-btn"><button class="btn btn-default multiselect-clear-filter" type="button">&#128269;</button></span>'}}
          onChange={this.handleChange}
          filterPlaceholder={tx('common.search')}
          multiple={ this.multiple }
          selectAllText={tx('ms.selectAll')}
          nonSelectedText={tx('ms.noneSelected')}
          onDropdownHidden={ this.handleDropdownHidden }
          allSelectedText={tx('ms.allSelected')}
          onSelectAll={ this.handleSelectAll }
          onDeselectAll={ this.handleDeselectAll }
          nSelectedText={tx('ms.nSelected')}
          id={this.props.obj.id}
        />
      </div>
    );
  }
}

export default MultiselectBoot;
