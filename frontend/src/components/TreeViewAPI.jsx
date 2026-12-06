import React from 'react';
import TreeView from './treeview-react-bootstrap';

import _ from 'lodash';
//import {getFS,getLinkDown} from '../common.js';
import {apiStr,waitApiMethod} from '../ws.js';

class TreeViewAPI extends React.Component {

  constructor(props) {
    super(props);
    this.treeRef = React.createRef();

    this.defaultTreeItemsObj=[{text: "Загрузка данных..."}];
    this.nodeSelectedOptimizeChange=false;
    if (typeof props.obj.nodeSelectedOptimizeChange==='boolean') {
      this.nodeSelectedOptimizeChange=props.obj.nodeSelectedOptimizeChange;  
    }
    this.typeChange='checkbox';
    if (!!props.obj.typeChange) {
      this.typeChange=props.obj.typeChange;  
    }

    this.onToggleExpanded=this.onToggleExpanded.bind(this);
    this.onToggleExpandedAddNodes=this.onToggleExpandedAddNodes.bind(this);
    this.onNodeAdded=this.onNodeAdded.bind(this);
    this.nodeSelected=this.nodeSelected.bind(this);
    this.getOneNode=this.getOneNode.bind(this);         

    this.state={
      nodesChecked:(typeof props.obj.nodesChecked==='object')?props.obj.nodesChecked:{}
    }
  }

  getOneNodeSelect(dataFSIn,idIn,thisV) {
    let node;
    if (!!thisV) {
      if (typeof thisV['dataFS']==='object') {
        node=thisV;
      }
      else {
        node=thisV.state.node;  
      }
    }
    const dataFS={
      text:this.getOneNode(dataFSIn),
      state:{selected:((!!thisV) && (this.typeChange==='checkbox'))?node.state.selected:false}
    };
    dataFSIn.isLoad=false;
    dataFSIn.id=idIn;
    if (dataFSIn.isDirectory) {
        //dataFS.nodes=[{id: idIn+'-0',name: '...',text:'...'}];
        dataFS.nodes=[];
        dataFS.state.expanded=false;
    }
    dataFS.dataFS=dataFSIn;
    return dataFS;
  }

  getChildrenSort(inChildren) {
    return inChildren.sort(function(a,b) {
      let result;
      if (((a.dataFS.isDirectory) & (b.dataFS.isDirectory)) || ((!a.dataFS.isDirectory) & (!b.dataFS.isDirectory))) {
          result=a.dataFS.name.localeCompare(b.dataFS.name);
      }
      else if ((a.dataFS.isDirectory) & (!b.dataFS.isDirectory)) {
          result=-1;
      }
      else if ((!a.dataFS.isDirectory) & (b.dataFS.isDirectory)) {
          result=1;
      }
      return result;
    });
  }

  getOneNode(dataFSIn) {
    if (!!!this.props.obj.getOneNode) {
      if (!dataFSIn.isDirectory) {
        return <div className="StyledTreeItemLabel" id={dataFSIn.id}><span className="labelVal">{dataFSIn.name}</span>
                  {/*<div className="StyledTreeItemLabelSize">{(dataFSIn.state.size/1024/1024).toFixed(3)+' МБ'}</div>
                  <div className="StyledTreeItemDownFile">
                    <a title="Скачать файл" onClick={(event)=>this.getViewDown(event,'down',dataFSIn)}>
                      <ImDownload2 style={{fontSize:'0.9rem'}}/>
                    </a>
                  </div>
                  {(['text','image','pdf'].indexOf(type)>-1)?
                  <div className="StyledTreeItemViewFile">
                    <a title="Просмотр файла" onClick={(event)=>this.getViewDown(event,'view',dataFSIn)}>
                      <GrView style={{fontSize:'.95em'}}/>
                    </a>
                  </div>:null}*/}
              </div>;
      }
      else {
        return dataFSIn.name;
      }
    }
    else {
      return  this.props.obj.getOneNode(dataFSIn,this);
    }
  }
   

  componentDidMount() {      
    if (!!this.props.obj.beforeGetApiRoot) {
      this.props.obj.beforeGetApiRoot(this.props.obj.rootParams,this);
    }
    /*console.log('apiStr',apiStr);
    console.log('this.props.obj.rootParams',this.props.obj.rootParams);*/
    const getApi=()=>{
      //console.log(apiStr);
      apiStr[this.props.obj.apiMethod](this.props.obj.rootParams).then((dataFS)=>{
        if ((this._unmounted) || (!this.treeRef.current)) {
          //ответ пришёл после размонтирования
          return;
        }
        this.treeRef.current.state.data=[];
        for (let i in dataFS.items) {
          this.treeRef.current.state.data.push(this.getOneNodeSelect(dataFS.items[i],'root-'+i));
        }
        if (this.treeRef.current.state.data.length>1) {
          this.treeRef.current.state.data=this.getChildrenSort(this.treeRef.current.state.data);
        }
        const newData=this.treeRef.current.setNodeId(_.clone({nodes: this.treeRef.current.state.data}),true);
        //console.log('TreeViewAPI before root setState',newData);
        this.treeRef.current.setState(
          {data: newData},
          ()=>{
            if (!!this.props.obj.afterRootInit) {
              this.props.obj.afterRootInit(this,dataFS);  
            }
          }
        );
      });      
    }
    if (typeof apiStr[this.props.obj.apiMethod]!=='function') {
      //метода ещё нет (ждём авторизации) - ожидание прекращается при размонтировании
      waitApiMethod(this.props.obj.apiMethod,this).then((isOk)=>{
        if (isOk) {
          getApi();
        }
      });
    }
    else {
      //console.log('TreeViewAPI getApi root');
      getApi();
    }
    if (!!this.props.obj.componentDidMount) {
      this.props.obj.componentDidMount(this)
    }
  }

  componentWillUnmount() {
    this._unmounted=true;
  }

  componentDidUpdate(prevProps, prevState, snapshot) {
    // Популярный пример (не забудьте сравнить пропсы):
    if (!!this.props.obj.componentDidUpdate) {
      this.props.obj.componentDidUpdate(prevProps, prevState, snapshot, this); 
    }
  }

  nodeSelected(selected,node,thisV) {
      //console.log('node',node);
     /* console.log('selected',selected);*/
      let prOk=true;
      if (!!this.props.obj.beforeNodeSelected) {
        prOk=this.props.obj.beforeNodeSelected(selected,node,thisV,this);
      }
      if (!prOk) {
        return false;
      }     

      const setChildrenState=(nodes, state)=> {
        const _this = this;
        if (nodes)
          nodes.forEach(function (nodeFE) {
            nodeFE.state.selected = state;
            /*const childNode=thisV.findNodeById(thisV.state.data,nodeFE.nodeId);
            if (!!childNode)
              childNode.state.selected = state;*/
            if (state) {
              if (!_this.nodeSelectedOptimizeChange) {
                _this.state.nodesChecked[nodeFE.dataFS.id]=nodeFE;
              }
              else {
                delete _this.state.nodesChecked[nodeFE.dataFS.id];  
              }             
            }
            else {
              delete _this.state.nodesChecked[nodeFE.dataFS.id];
            }
            setChildrenState(nodeFE.nodes, state);
          });
      }

      const searcheChildId=[node.dataFS.id];
      const setParentSelectable=(nodeIn,selectedIn)=> {
        if (!nodeIn.parentNode || !nodeIn.parentNode.state)
          return;
        if ((selectedIn) & (!!nodeIn.parentNode/*.parentNode*/)) {
          //проверяем, что выбраны все папки
          for (var i = 0; i < nodeIn.parentNode/*.parentNode*/.nodes.length; i++) {
            const tekNode=nodeIn.parentNode/*.parentNode*/.nodes[i];
            if ((searcheChildId.indexOf(tekNode.dataFS.id)<0) && (!tekNode.state.selected)) {
              selectedIn=false;
              break;
            }
          }
        }
        nodeIn.parentNode.state.selected = selectedIn;
        //иногда теряется ссылка при переотрисовке на элемент в data
        //явно находим
        /*const parentNode=thisV.findNodeById(thisV.state.data,nodeIn.parentNode.nodeId);
        if (!!parentNode)
          parentNode.state.selected = selectedIn; 
        убрали реакцию на изменение props в treeview-react-bootstrap.jsx,
        т.к. срабатывает при изменение paramGroup*/    
        if (!selectedIn) {
          delete this.state.nodesChecked[nodeIn.parentNode.dataFS.id];
        }
        else {
          this.state.nodesChecked[nodeIn.parentNode.dataFS.id]=nodeIn.parentNode;          
        }
        if (this.nodeSelectedOptimizeChange) {
          for (const oneChildNode of nodeIn.parentNode.nodes) {
            if ((!selectedIn) && (oneChildNode.state.selected)) {
              this.state.nodesChecked[oneChildNode.dataFS.id]=oneChildNode;
            }
            else if (selectedIn) {
              delete this.state.nodesChecked[oneChildNode.dataFS.id];    
            }    
          }
        }
        //дополнительно запоминаем измененные ноды, т.к. в рекурсии состоянии по ним остается неизменным до перерисовки
        searcheChildId.push(nodeIn.parentNode.dataFS.id);
        setParentSelectable(nodeIn.parentNode,selectedIn);
      }

      if (this.typeChange==='checkbox') {
        setChildrenState(node.nodes, selected);
        setParentSelectable(node,selected);
        //node.nodeId - ненадежный идентификатор при построении может поменяться
        if (selected) {
          this.state.nodesChecked[node.dataFS.id]=node;
        }
        else {
          delete this.state.nodesChecked[node.dataFS.id];
        }
      }
      else if (this.typeChange==='radio') {
        const nodesCheckedKeys=Object.keys(this.state.nodesChecked);
        if (nodesCheckedKeys.length===1) {
          if ((typeof this.state.nodesChecked[nodesCheckedKeys[0]]==='object') && (typeof this.state.nodesChecked[nodesCheckedKeys[0]]['state']==='object')) {
            //иногда необходимо просто отметить выбранный, чтобы при настоящем выборе сделать правильные действия
            //например при редактировании объекта у которого свойство задано как нода дерева
            //в этом случае у выбранного элемента стоит значение false, а не объект ноды
            this.state.nodesChecked[nodesCheckedKeys[0]].state.selected = false;
          }
          delete this.state.nodesChecked[nodesCheckedKeys[0]];          
        }
        else if (nodesCheckedKeys.length>1) {
          console.log('treeViewApi err change radio');
        }
        this.state.nodesChecked[node.dataFS.id]=node;
      }
      //node.state.selected=!node.state.selected;
      if (!!this.props.obj.nodeSelected) {
        this.props.obj.nodeSelected(selected,node,thisV,this)
      }
      //this.treeRef.current.setState({data:this.treeRef.current.state.data});
      //console.log('this.state.nodesChecked',this.state.nodesChecked);
  }

  onToggleExpandedAddNodes(event,prPlaceRun,thisV,node,dataFS) {
    if (!!dataFS.items) {
      node.dataFS.isLoad=true;
      const dataFSLength=Object.keys(dataFS.items).length;
      //thisV.removeNodeById(node.nodes[0].nodeId);
      if (dataFSLength>0)  {
        let addMass=[];
        for (let k in dataFS.items) {
          addMass.push(this.getOneNodeSelect(dataFS.items[k],node.dataFS.id+'-'+k,node));
        }
        if (addMass.length>1) {
          addMass=this.getChildrenSort(addMass);
        }
        if (prPlaceRun==='in')
          thisV.addNode(addMass);
        else
          this.treeRef.current.addNode(node, addMass);
        if ((node.state.selected) && (this.typeChange==='checkbox')) {
          for (const oneNode of node.nodes) {
            this.state.nodesChecked[oneNode.dataFS.id]=oneNode;  
          }                
        }
        this.treeRef.current.setState(
          {data: this.treeRef.current.state.data},
          //{data: this.treeRef.current.setNodeId(_.clone({nodes: this.treeRef.current.state.data}))},
          ()=>{
            if (!!this.props.obj.afterToggleExpanded) {
              this.props.obj.afterToggleExpanded(event,prPlaceRun,node,this,thisV,dataFS);
            }  
          }
        );              
      }
    }
  }

  onToggleExpanded(event,thisV) {
    let prPlaceRun='in',
        node;
    if (typeof thisV['dataFS']==='object') {
      prPlaceRun='out';
      //может вызываться принудительно извне: в этом случае вид данных другой
      node=thisV;
    }
    else {
      node=thisV.state.node;  
    }
    if (!node.dataFS.isLoad) {
      this.props.obj.stateLoadObj.current.handleShow();
      const paramsApi={...node.dataFS};
      if (!!this.props.obj.beforeGetApi) {
        this.props.obj.beforeGetApi(paramsApi,thisV,this);
      }
      apiStr[this.props.obj.apiMethod](paramsApi).then((dataFS)=>{              
        this.onToggleExpandedAddNodes(event,prPlaceRun,thisV,node,dataFS);
        this.props.obj.stateLoadObj.current.handleHide();
      });
    }
    else if (!!this.props.obj.afterToggleExpanded) {
      this.props.obj.afterToggleExpanded(event,prPlaceRun,node,this,thisV);
    } 
    node.state.expanded=!node.state.expanded;
  }

  onNodeAdded(nodeParent,newNode,thisV) {
      if (!!this.props.obj.onNodeAdded) {
        this.props.obj.onNodeAdded(nodeParent,newNode,thisV,this)  
      }
  }

  render() {
    const Panel=()=>{
      if (!!this.props.obj.panel) {
        return <div className="TreeViewFilesPanel">
                  {this.props.obj.panel(this)}
                </div>
      }
      else {
        return null;
      }
    }

    return (
      <div className="divForTreeViewRoot">        
        <Panel/>
        <div className="divForTreeView">
          <TreeView
            data={[...this.defaultTreeItemsObj].map(r=>{return {...r}})/*начальный текст подрузки корневых узлов*/}
            selectable={true}
            ref={this.treeRef}
            expanded={false}
            nodeSelected={this.nodeSelected}
            onToggleExpanded={this.onToggleExpanded}
            onNodeAdded={this.onNodeAdded}
            componentWillReceivePropsUpd={false}
          />
        </div>
      </div>
    );
  }
}

export default TreeViewAPI;
