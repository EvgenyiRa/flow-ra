import React from 'react';
import PropTypes from 'prop-types';
import _ from 'lodash';

let treeviewSpanStyle = {
  "width": "1rem",
  "height": "1rem"
};

let treeviewSpanIndentStyle = {};
//let treeviewSpanIndentStyle = treeviewSpanStyle;
//treeviewSpanIndentStyle["marginLeft"] = "10px";
//treeviewSpanIndentStyle["marginRight"] = "10px";

let treeviewSpanIconStyle = treeviewSpanStyle;
//treeviewSpanIconStyle["marginLeft"] = "10px";
//treeviewSpanIconStyle["marginRight"] = "5px";

class TreeView extends React.Component {

  constructor(props) {
    super(props);

    this.nodesQuantity = 0;
    this.componentWillReceivePropsUpd=true;
    if (typeof props.componentWillReceivePropsUpd==='boolean') {
      this.componentWillReceivePropsUpd=props.componentWillReceivePropsUpd;  
    }    

    /*this.state = {data: props.data};
     this.someData = _.clone(props.data);
     this.setNodeId({nodes: this.state.data});*/


    this.state = {data: this.setNodeId(_.clone({nodes: props.data}))};


    this.findNodeById = this.findNodeById.bind(this);
    this.setChildrenState = this.setChildrenState.bind(this);
    this.setParentSelectable = this.setParentSelectable.bind(this);
    this.checkParentEmpty = this.checkParentEmpty.bind(this);
    this.nodeSelected = this.nodeSelected.bind(this);
    this.nodeDoubleClicked = this.nodeDoubleClicked.bind(this);
    this.addNode = this.addNode.bind(this);
    this.removeNode = this.removeNode.bind(this);
    this.setNodeId = this.setNodeId.bind(this);
  }

  componentWillReceiveProps(nextProps) {
    if (this.componentWillReceivePropsUpd) {
      this.nodesQuantity = 0;
      this.setState({data: this.setNodeId(_.clone({nodes: nextProps.data}))});
    }
  }

  setNodeId(node,isRoot) {
    if (typeof isRoot!=='boolean') {
      isRoot=false;  
    }

    if (!node.nodes) return;

    return node.nodes.map(childNode => {
      let stateNode;
      if (!!childNode.state) {
          stateNode=childNode.state;
      }
      else {
          stateNode={};
      }
      return {
        nodeId: this.nodesQuantity++,
        nodes: this.setNodeId(childNode),
        parentNode: (!isRoot)?node:undefined,
        state: {
          selected: (typeof stateNode.selected==='boolean') ? stateNode.selected : false,
          expanded: (typeof stateNode.expanded==='boolean') ? stateNode.expanded : false,
          //visible: (typeof stateNode.visible==='boolean') ? stateNode.visible : true,
        },
        text: childNode.text,
        icon: childNode.icon,
        dataFS: childNode.dataFS
      }
    });

  }

  findNodeById(nodes, id, attrIn, prDataFs) {
    let _this = this;
    let result;
    if (typeof attrIn==='undefined') {
      attrIn='nodeId';
    }
    if (typeof prDataFs!=='boolean') {
      prDataFs=false;
    }
    if (nodes)
      if (!prDataFs) {
        nodes.forEach(function (node) {
          if (node[attrIn] == id) result = node;
          else {
            if (node.nodes) {
              result = _this.findNodeById(node.nodes, id, attrIn, prDataFs) || result;
            }
          }
        });
      }
      else {
        const attrInIsArray=Array.isArray(attrIn);
        nodes.forEach(function (node) {
          if (attrInIsArray) {
            let prSearhe=true;
            for (const key in attrIn) {
              if (node.dataFS[attrIn[key]]!==id[key]) {
                prSearhe=false;
                break;  
              }
            }
            if (prSearhe) {
              result = node;  
            }
            else {
              result = _this.findNodeById(node.nodes, id, attrIn, prDataFs) || result;  
            }
          }
          else {
            if (node.dataFS[attrIn] == id) result = node;
            else {
              if (node.nodes) {
                result = _this.findNodeById(node.nodes, id, attrIn, prDataFs) || result;
              }
            }
          }
        });  
      }
    return result;
  }

  deleteById(obj, id) {
    if (!obj || obj.length <= 0)
      return [];
    let arr = [];
    _.each(obj, (val) => {
      if (val.nodes && val.nodes.length > 0)
        val.nodes = this.deleteById(val.nodes, id);

      if (val.nodeId !== id) {
        arr.push(val);
      }
    });
    return arr;
  }

  setChildrenState(nodes, state) {
    let _this = this;
    if (nodes)
      nodes.forEach(function (node) {
        node.state.selected = state;
        _this.setChildrenState(node.nodes, state);
      });
  }

  setParentSelectable(node,selected) {
    if (!node.parentNode || !node.parentNode.state)
      return;
    node.parentNode.state.selected = (typeof selected==='boolean')?selected:true;
    this.setParentSelectable(node.parentNode,selected);
  }

  checkParentEmpty(node) {
    let parent = node.parentNode;
    if (!parent.state || !parent.state.selected)
      return;
    if (parent.nodes.every((childNode) => !childNode.state.selected)) {
      parent.state.selected = false;
      this.checkParentEmpty(parent);
    }
  }

  nodeSelected(nodeId, selected) {
    let node = this.findNodeById(this.state.data, nodeId);
    node.state.selected = selected;
    if (!!this.props.nodeSelected) {
        this.props.nodeSelected(selected,node,this)
    }
    else {
      /*if (!selected)
       this.setParent(node);*/
      //this.setParentSelectable(node);
      /*else
       this.checkParentEmpty(node);
      this.setChildrenState(node.nodes, selected);*/
      if (this.props.onClick)
        this.props.onClick(selected,node,this);
    }
    this.setState({data: this.state.data});
  }

  nodeDoubleClicked(nodeId, selected) {
    let node = this.findNodeById(this.state.data, nodeId);
    if (this.props.onDoubleClick)
      this.props.onDoubleClick(this.state.data, node);
  }

  convert(obj) {
    if (!obj || obj.length <= 0)
      return [];
    return _.map(obj, (val) => {
      let treeNodeData = {
        text: val.text,
        selected: val.state.selected
      };
      let children = this.convert(val.nodes);
      if (children.length > 0)
        treeNodeData.nodes = children;
      return treeNodeData;
    });
  }

  addNode(nodeId, data) {
    let node;
    if (typeof nodeId==='object') {
      node = nodeId;  
    }
    else {
      node = this.findNodeById(this.state.data, nodeId);
    }

    const oneAdd=(dataIn)=>{
      let newNode = {
        text: dataIn.text,
        state: (!!dataIn.state)?dataIn.state:{},
        parentNode: node,
        nodeId: this.nodesQuantity++,
        dataFS:dataIn.dataFS
      };
      if (!!dataIn.nodes) {
          newNode.nodes=dataIn.nodes
      }

      if (node.nodes) {
        node.nodes.push(newNode)
      } else {
        node.nodes = [newNode]
      }
      return newNode;
    }
    let newNode2;
    if (Array.isArray(data)) {
      newNode2=[];
      for (const item of data) {              
          newNode2.push(oneAdd(item));
      };
    }
    else {
        newNode2=oneAdd(data);
    }

    //console.log(this.convert(this.state.data));

    if (this.props.onNodeAdded)
      this.props.onNodeAdded(node,newNode2,this);
  }

  removeNode(nodeId) {
    let newData=_.clone(this.state.data);
    const delOne=(nodeIdIn)=>{
      if (prOk) {
        newData = this.deleteById(newData, nodeIdIn);
        if(newData.length === 0)
          prOk=false;
      }
    }
    let prOk=true;
    if (Array.isArray(nodeId)) {
      for (const item of nodeId) {      
          delOne(item);
      };
    }
    else {
        delOne(nodeId);
    }
    if (!prOk) {
      return;
    }
    this.setState({data: newData});
    if (this.props.onNodeRemoved)
      this.props.onNodeRemoved(newData);
  }

  render() {
    let data = this.state.data;
    let children = [];
    if (data) {
      let _this = this;
      data.forEach(function (node) {
        children.push(React.createElement(TreeNode, {
          node: node,
          key: node.nodeId,
          level: 1,
          visible: true,
          expanded:(typeof _this.props.expanded==='boolean')?_this.props.expanded:true,
          onSelectedStatusChanged: _this.nodeSelected,
          onNodeDoubleClicked: _this.nodeDoubleClicked,
          onToggleExpanded:_this.props.onToggleExpanded,
          addNode: _this.addNode,
          removeNode: _this.removeNode,
          options: _this.props,
          nodes: _this.state.data,
          allowNew: _this.props.allowNew
        }));
      });
    }

    return (
        <div classID="treeview" className="treeview">
          <ul className="list-group">
            {children}
          </ul>
        </div>
    )
  }
}

TreeView.propTypes = {
  levels: PropTypes.number,
  expandIcon: PropTypes.string,
  selectable: PropTypes.bool,

  emptyIcon: PropTypes.string,
  nodeIcon: PropTypes.string,

  color: PropTypes.string,
  backColor: PropTypes.string,
  borderColor: PropTypes.string,
  onhoverColor: PropTypes.string,
  selectedColor: PropTypes.string,
  selectedBackColor: PropTypes.string,

  enableLinks: PropTypes.bool,
  highlightSelected: PropTypes.bool,
  showBorder: PropTypes.bool,
  showTags: PropTypes.bool,

  nodes: PropTypes.arrayOf(PropTypes.object)
};

TreeView.defaultProps = {
  levels: 2,
  selectable: true,

  expandIcon: 'glyphicon glyphicon-plus',
  collapseIcon: 'glyphicon glyphicon-minus',
  emptyIcon: 'glyphicon',
  nodeIcon: 'glyphicon glyphicon-stop',
  unselectedIcon: 'glyphicon glyphicon-unchecked',
  selectedIcon: 'glyphicon glyphicon-check',

  color: "#428bca",
  backColor: undefined,
  borderColor: undefined,
  onhoverColor: '#F5F5F5',
  selectedColor: '#000000',
  selectedBackColor: '#FFFFFF',

  enableLinks: false,
  highlightSelected: true,
  showBorder: true,
  showTags: false,

  nodes: []
};

export class TreeNode extends React.Component {

  constructor(props) {
    super(props);
    let expanded=true;
    if (!!props.node.state) {
      if (typeof props.node.state.expanded==='boolean') {
          expanded=props.node.state.expanded;
      }
    }
    this.state = {node: props.node, expanded: expanded};
    /*this.expanded = (props.node.state && props.node.state.hasOwnProperty('expanded')) ?
     props.node.state.expanded :
     (this.props.level < this.props.options.levels);*/
    this.selected = (props.node.state && props.node.state.hasOwnProperty('selected')) ?
        props.node.state.selected :
        false;
    this.toggleExpanded = this.toggleExpanded.bind(this);
    this.toggleSelected = this.toggleSelected.bind(this);
    this.doubleClicked = this.doubleClicked.bind(this);
    this.newNodeForm = this.newNodeForm.bind(this);
    this.addNode = this.addNode.bind(this);
    this.removeNode = this.removeNode.bind(this);
    this.removeNodeById = this.removeNodeById.bind(this);
  }

  componentWillReceiveProps(nextProps) {
    this.setState({node: nextProps.node/*, expanded: true*/});
    /*this.expanded = (nextProps.node.state && nextProps.node.state.hasOwnProperty('expanded')) ?
     nextProps.node.state.expanded :
     (this.props.level < this.props.options.levels);*/
    this.selected = (nextProps.node.state && nextProps.node.state.hasOwnProperty('selected')) ?
        nextProps.node.state.selected :
        false;
  }

  toggleExpanded(event) {
    this.setState({expanded: !this.state.expanded},()=>{
      if (!!this.props.onToggleExpanded)
        this.props.onToggleExpanded(event,this);
    });
    event.stopPropagation();
  }

  toggleSelected(event) {
    let selected = !this.props.node.state.selected;
    this.props.onSelectedStatusChanged(this.state.node.nodeId, selected);
    event.stopPropagation();
  }

  doubleClicked(event) {
    let selected = !this.props.node.state.selected;
    this.props.onNodeDoubleClicked(this.state.node.nodeId, selected);
    event.stopPropagation();
  }

  newNodeForm(event) {
    this.setState({addNode: !this.state.addNode});
    event.stopPropagation();
  }

  addNode(data) {
    /*if (!new RegExp('^[a-zA-Z0-9]+$').test(this.refs.newNodeName.value)) {
      this.refs.newNodeName.setCustomValidity("Incorrect format");
      return false;
    }*/
    if (!new RegExp('^[a-zA-Z0-9]+$').test(data.text)) {
      this.refs.newNodeName.setCustomValidity("Incorrect format");
      return false;
    }
    this.setState({addNode: false});
    //console.log("ref", this.refs.newNodeName.value);
    //console.log("ref", data);
    //this.props.addNode(this.state.node.nodeId, this.refs.newNodeName.value);
    this.props.addNode(this.state.node.nodeId, data);
    //this.setState({expanded: true});
    //event.stopPropagation();
  }

  removeNode(event) {
    this.props.removeNode(this.state.node.nodeId);
    if (!!event) {
      event.stopPropagation();
    }
  }

  removeNodeById(nodeId) {
      this.props.removeNode(nodeId);
  }

  render() {
    let node = _.clone(this.props.node);
    let options = _.clone(this.props.options);

    let style;

    if(this.props.options.selectable) node.icon = (node.state.selected) ? options.selectedIcon : options.unselectedIcon;

    if (!this.props.visible) {

      style = {
        display: 'none'
      };
    }
    else {

      if (options.highlightSelected && node.state.selected) {
        style = {
          color: options.selectedColor,
          backgroundColor: options.selectedBackColor
        };
      }
      else {
        style = {
          color: node.color || options.color,
          backgroundColor: node.backColor || options.backColor
        };
      }

      if (!options.showBorder) {
        style.border = 'none';
      }
      else if (options.borderColor) {
        style.border = '1px solid ' + options.borderColor;
      }
    }

    let indents = [];
    for (let i = 0; i < this.props.level - 1; i++) {
      indents.push(
          <span className='indent' style={treeviewSpanIndentStyle} key={i}> </span>
      )
    }

    let expandCollapseIcon;
    if (node.nodes) {
      if (!this.state.expanded) {
        expandCollapseIcon = (
            <span className={options.expandIcon} style={treeviewSpanStyle}
                  onClick={this.toggleExpanded}> </span>
        )
      }
      else {
        expandCollapseIcon = (
            <span className={options.collapseIcon} style={treeviewSpanStyle}
                  onClick={this.toggleExpanded}>   </span>
        )
      }
    }
    else {
      expandCollapseIcon = (
          <span className={options.emptyIcon} style={treeviewSpanStyle}> </span>
      )
    }

    let nodeIcon = (node.icon || options.nodeIcon) ? (
        <span className={'icon'} onClick={this.toggleSelected} style={treeviewSpanIconStyle}> <i
            className={node.icon || options.nodeIcon}> </i> </span>
    ) : "";

    let nodeText;
    if (options.enableLinks) {
      nodeText = (
          <a href={ node.href}> {node.text} </a>
      )
    }
    else {
      nodeText = (
          <span className="value" style={treeviewSpanStyle}> {node.text} </span>
      )
    }

    let badges;
    if (options.showTags && node.tags) {
      badges = node.tags.map(function (tag) {
        return (
            <span className={'badge'} style={treeviewSpanStyle}> {tag} </span>
        )
      });
    }

    let children = [];
    if (node.nodes) {
      let _this = this;
      node.nodes.forEach(function (node) {
        children.push(React.createElement(TreeNode, {
          node: node,
          key: node.nodeId,
          level: _this.props.level + 1,
          visible: _this.state.expanded && _this.props.visible,
          onSelectedStatusChanged: _this.props.onSelectedStatusChanged,
          onNodeDoubleClicked: _this.props.onNodeDoubleClicked,
          onToggleExpanded:_this.props.onToggleExpanded,
          addNode: _this.props.addNode,
          removeNode: _this.props.removeNode,
          options: options,
          allowNew: _this.props.allowNew
        }));
      });
    }

    let addButton = this.props.allowNew ? (
        <span className="glyphicon glyphicon-plus addElement" style={{float:"right", cursor:"pointer"}}
              onClick={this.newNodeForm}></span>) : "";

    let removeButton = this.props.options.removable ? (
        <span className="glyphicon glyphicon-remove removeElement" style={{cursor:"pointer"}}
              onClick={this.removeNode}></span>) : "";

    let newNode;

    if (this.state.addNode) {
      newNode = (<div className="input-group">
            <input type="text" className="form-control nodeName" ref="newNodeName"/>
          <span className="input-group-btn">
            <span className="btn btn-primary submitNode" onClick={this.addNode}>Add</span>
          </span>
          </div>
      );
    }

    style["cursor"] = "pointer";

    let treeNode = (
        <li className="list-group-item"
            style={style}
            onDoubleClick={this.doubleClicked}
            key={node.nodeId}>
          {indents}
          {expandCollapseIcon}
          {nodeIcon}
          {removeButton}
          {nodeText}
          {badges}
          {addButton}
          {newNode}
          {children}
        </li>
    );

    return (
        <ul className="treeNode">
          {treeNode}
        </ul>
    );
  }
}

export default TreeView;
