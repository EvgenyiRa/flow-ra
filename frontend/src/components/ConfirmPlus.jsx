import React from 'react';
import Modal from 'react-bootstrap/Modal';
import Button from 'react-bootstrap/Button';
import {tx,txs} from '../i18n.js';

import $ from 'jquery'

class ConfirmPlus extends React.Component {
  constructor(props) {
      super(props);
      this.handleClick = this.handleClick.bind(this);
      this.handleShow = this.handleShow.bind(this);
      this.state = {
        show:false,
        text:'',
        callback:undefined,
        size:'sm'
      };
  }

  handleClick(value) {
    this.setState({show:false,text:''});
    if (!!this.state.callback) {
      this.state.callback(value);
      this.setState({callback:undefined});
    }
  }

  handleShowFocus() {
    $('div.fade.modal.show div.modal-footer button:first').focus();
  }

  handleShow(textIn,callbackIn,sizeIn) {
      if (!!!sizeIn) {
          sizeIn='sm';
      }
      this.setState({show:true,
                     text:textIn,
                     callback:callbackIn,
                     size:sizeIn});
  }

  render() {
    return (
      <Modal onEntered={ this.handleShowFocus } size={this.state.size} show={ this.state.show } centered onHide={()=>this.handleClick(false)} aria-labelledby="contained-modal-title-vcenter">
        <Modal.Header closeButton>
          <Modal.Title id="contained-modal-title-vcenter">
            {tx('confirm.title')}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="show-grid">
          {(typeof this.state.text==='string')?txs(this.state.text):this.state.text}
        </Modal.Body>
        <Modal.Footer>
          <Button onClick={()=>this.handleClick(true)} variant="primary">OK</Button>
          <Button onClick={()=>this.handleClick(false)} variant="primary">{tx('common.cancel')}</Button>
        </Modal.Footer>
      </Modal>
    );
  }
}

export default ConfirmPlus;
