import React from 'react';
import Modal from 'react-bootstrap/Modal';
import Button from 'react-bootstrap/Button';
import {tx,txs} from '../i18n.js';
import {modalExitProps} from './modalExitGuard.js';
//

import $ from 'jquery';

class AlertPlus extends React.Component {
  constructor(props) {
      super(props);
      this.handleClick = this.handleClick.bind(this);
      this.handleShow = this.handleShow.bind(this);
      this.handleShowFocus = this.handleShowFocus.bind(this);
      this.defState={
        show:false,
        text:'',
        size:'sm',
        callback:undefined,
        title:undefined,//заголовок по умолчанию - common.message на текущем языке
        headerStyle:undefined
      };
      this.state = {...this.defState};
  }

  async handleClick() {
    this.setState({show:false,text:''});
    if (!!this.state.callback) {
      await this.state.callback(this);
      this.setState({...this.defState});
    }
  }

  handleShowFocus() {
    $('div.fade.modal.show div.modal-footer button').focus();
  }

  handleShow(textIn,callbackIn,sizeIn,titleIn,headerStyle) {
      if (!!!sizeIn) {
        sizeIn=this.defState.size;
      }
      if (!!!titleIn) {
        titleIn=this.defState.title;
      }
      this.setState({
        show:true,
        text:textIn,
        size:sizeIn,
        callback:callbackIn,
        title:titleIn,
        headerStyle
      });
  }

  render() {
    return (
      <Modal {...modalExitProps} onEntered={ this.handleShowFocus } size={this.state.size} show={ this.state.show } centered onHide={()=>this.handleClick()} aria-labelledby="contained-modal-title-vcenter">
        <Modal.Header closeButton style={this.state.headerStyle}>
          <Modal.Title id="contained-modal-title-vcenter">
            {this.state.title ?? tx('common.message')}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="show-grid" style={{overflowWrap:'break-word'}}>
          {/*текст может быть ключом с сервера (srv.*) - переводится, остальной текст - как есть*/}
          {(typeof this.state.text==='string')?txs(this.state.text):this.state.text}
        </Modal.Body>
        <Modal.Footer>
          <Button onClick={()=>this.handleClick()} variant="primary">OK</Button>
        </Modal.Footer>
      </Modal>
    );
  }
}

export default AlertPlus;
