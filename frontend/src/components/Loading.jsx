import React from 'react';
import ProgressBar from 'react-bootstrap/ProgressBar';

class Loading extends React.Component {
  constructor(props) {
    super(props);
    //console.log('props',props);
    this.handleShow = this.handleShow.bind(this);
    this.handleHide = this.handleHide.bind(this);
    this.state = {
      vis:0,
      style:(typeof this.props?.obj?.style==='object')?{...this.props.obj.style}:{}
    };    
  }

  handleShow() {
    this.setState((state) => ({vis:state.vis+1}));
  }

  handleHide() {
    this.setState((state) => ({vis:Math.max(0,state.vis-1)}));
  }

  render() {
    var dStyle={};    
    if (this.state.vis>0) {
      dStyle.display='block';  
    }
    else {
      dStyle.display='none';  
    }
    dStyle=Object.assign(dStyle,this.state.style);
    return (
      <div className="divLoading" style={dStyle}>
        <ProgressBar animated now={0} />
      </div>
    );    
  }
}

export default Loading;
