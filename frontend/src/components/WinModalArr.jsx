import React from 'react';
import WinModal from './WinModal';

class WinModalArr extends React.Component {
    constructor(props) {
        super(props);
        this.add = this.add.bind(this);
        this.state = {
          items:{},
          idx:0
        }  
    }

    add(propsIn) {
      const ref=React.createRef();        
      this.setState((prevState)=>{
        const newIdx=prevState.idx+1;
        propsIn.delFromMass=()=>{
          ref.current.setDefState(()=>{
            this.setState((prevState2)=>{
              const items={
                ...prevState2.items
              }
              delete items[newIdx];
              return {items};
            });
          }); 
        };
        if (typeof propsIn?.handleButtonCancel!=='function') {          
          propsIn.handleButtonCancel=(thisV)=>{
            thisV.state.delFromMass();              
          }
        }
        const items= {
          ...prevState.items,
          ...{[newIdx]:{obj:propsIn,ref}}
        }
        return {
          items,
          idx:newIdx
        };
      });
      return ref;  
    }

    render() {      
      return (
        <>
          {Object.entries(this.state.items).map(([key, props]) => {
            return <WinModal 
              key={key}
              ref={props.ref}
              obj={props.obj}
            />
          })}
        </>
      );
    }
}

export default WinModalArr;
