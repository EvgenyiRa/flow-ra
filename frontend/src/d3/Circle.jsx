import React from "react";
import * as d3 from "d3";

import {apiStr} from '../ws.js';
import {getParamForAPI,getParamDiff} from '../system.js';

/**Набор данных по АПИ передается со строгим набором полей:
* COUNT - Кол-во единиц в секторе
* COUNT_P - Процент содержания,
* NAME - Наименование сектора,
* COLOR - цвет сектора
**/

const Circle = ({ obj={} }) => {
  //console.log('obj',obj);
  const svgRef = React.useRef(null);
  const [prevProps, setPrevProps] = React.useState({});
  // to detect what line to animate we should store previous data state
  const { width, height, margin = {},legends=[] } = obj.dimensions;
  /*const svgWidth = width + margin.left + margin.right;
  const svgHeight = height + margin.top + margin.bottom;*/

  /*ширина графика*/
  const chartWidth = width - margin.right - margin.left;
  /*высота графика*/
  const chartHeight = height - margin.top - margin.bottom;

  const radius =  Math.min(chartWidth, chartHeight) / 2;

  if (typeof obj.uniqueSeries!=='boolean') {
    obj.uniqueSeries=false;
  }

  React.useEffect(() => {
    const getDataAPI=(prevProps)=> {
      if (obj.stateLoadObj.current!==null) {
        obj.stateLoadObj.current.handleShow();
      }
      const thisV=this;
      const parForAPI=getParamForAPI(obj);
      let prOk=true;
      if (!!obj.beforeGetAPI) {
          prOk=obj.beforeGetAPI(obj,parForAPI,prevProps);
      }
      if (prOk) {
        const setRes=async (data)=>{
          if (!!obj.beforeSetData) {
              await obj.beforeSetData(obj,data);
          }
          if (obj.stateLoadObj.current!==null) {
            obj.stateLoadObj.current.handleHide();
          }

          const svg = d3.select(svgRef.current);
          svg.selectAll("*").remove(); // Clear svg
          // Добавление легенды
          let series;
          if (!obj.uniqueSeries) {
            series= data.map((el)=>
              ({yColumn: el.NAME, color: el.COLOR, yAxis: "rigth"})
            );
          }
          else {
            //Оставляем только уникальные
            const objUn={};
            series=[];
            for (let el of data) {
                if (!objUn.hasOwnProperty(el.NAME)) {
                    objUn[el.NAME]=true;
                    series.push({yColumn: el.NAME, color: el.COLOR, yAxis: "rigth"});
                }
            }
          }
          var legend = svg.append("g")
                        .attr("class", "legend")
                        .attr("height", radius*2)
                        .attr("width", 200)
                        .attr("transform", "translate(30,30)");

            legend.selectAll('rect').data(series).enter()
              .append("rect")
              .attr("x", margin.left+radius*2)
              .attr("y", function(d, i){
                return (i-1) *20+margin.top;
              })
              .attr("width", 10).attr("height", 10)
              .style("fill", function(d) {return d.color; });

            legend.selectAll('text').data(series).enter()
              .append("text")
              .attr("x", margin.left+radius*2+15)
              .attr("y", function(d, i){
                return (i-1) *20 + margin.top+10;
              })
              .text(function(d) { return d.yColumn; });

              //Create group element to hold pie chart
              var g = svg.append("g")
                  .attr("transform", "translate(" + (margin.left+radius) + "," + (margin.top+radius) + ")") ;

              /*var color = d3.scaleOrdinal(d3.schemeCategory10);*/

              var pie = d3.pie().value(function(d) {
                      return d.COUNT_P;
                  });

              var path = d3.arc()
                  .outerRadius(radius)
                  .innerRadius(0);

              var arc = g.selectAll("arc")
                  .data(pie(data))
                  .enter()
                  .append("g")
                  .attr("id", function (d, i) { return i; });

              arc.append("path")
                  .attr("d", path)
                  .attr("fill", function(d) {
                      return d.data.COLOR;
                  });

              /*arc.on("mouseenter", function (event, i) {
                      event.target.childNodes[1].style.display="block";
                  })
                  .on("mouseleave", function (event, i) {
                      event.target.childNodes[1].style.display="none";
                  }); ниже правильней т.к. в этом случае происходит перекрытие элементов*/
              arc.on("mouseenter", function (event) {
                      const thisV=d3.select(this);
                      thisV.select("#label" + event.target.id).style("display", "block");
                      thisV.raise();
                  })
                  .on("mouseleave", function (event) {
                      d3.select(this).select("#label" + event.target.id).style("display", "none");
                  });

              var label = d3.arc()
                  .outerRadius(radius)
                  .innerRadius(0);

              /*Ниже код для добавления всплывающей подсказки*/
              var labelsContainers = arc
                  .append("g")
                  .attr("class", "label")
                  .attr("transform", function (d) {
                      return "translate(" + label.centroid(d) + ")";
                  })
                  .attr("id", function (d, i) { return "label" + i; })
                  .style("display", "none")
                  .style("font", '12px "Helvetica Neue", Helvetica, Arial, sans-serif');
              labelsContainers.append("polygon")
                  .attr("points", "0,0 -5,-10 -50,-10 -50,-50 50,-50 50,-10 5,-10")
                  .style("fill", "#FFFFFF")
                  .style("stroke","#A64100")
                  .style("stroke-width","3");
              labelsContainers.append("text")
                  .attr("id", function (d, i) { return "date" + i; })
                  .attr("x", "0")
                  .attr("y", function (d) {
                      return -35;
                  })
                  .style("text-anchor", "middle")
                  .text(function (d) {
                    if (!!obj.getTextForLabelsContainers) {
                      return obj.getTextForLabelsContainers(d,obj);
                    }
                    else {
                      return d.data.COUNT+' '+obj.measure;
                    }
                  });
              labelsContainers.append("text")
                  .attr("id", function (d, i) { return "value" + i; })
                  .attr("x", "0")
                  .attr("y", function (d) {
                      return -15;
                  })
                  .style("text-anchor", "middle")
                  .text(function (d) { return (d.data.COUNT_P*100).toFixed(2)+'%'; });
        }
        const getApi=async ()=>{
          //console.log(apiStr);
          if (!!obj.apiMethod) {
            //console.log(apiStr);
            const res=await apiStr[obj.apiMethod](parForAPI);
            setRes(res);
          }
          else if (!!obj.apiDataFunc) {
              const res=await obj.apiDataFunc(obj,prevProps);
              setRes(res);
          }
        }
        if ((typeof apiStr[obj.apiMethod]==='function') || (!!obj.apiDataFunc)) {
            getApi();
        }
        else if (typeof obj.apiMethod==='string') {
            const timerId = setInterval(() => {
              if (typeof apiStr[obj.apiMethod]==='function') {
                clearInterval(timerId);
                getApi();
              }
            }, 100);
        }
      }
      else if (obj.stateLoadObj.current!==null) {
        obj.stateLoadObj.current.handleHide();
      }
      setPrevProps(obj);
    }
    if (getParamDiff(obj,prevProps)) {
        getDataAPI(prevProps);
    }
    else if ((!!obj.apiData) & (!!obj.apiDataFunc) & (!!!obj.apiMethod)) {
        if (obj.apiData!==prevProps.apiData) {
            getDataAPI(prevProps);
        }
    }
    if (!!obj.componentDidUpdate) {
        obj.componentDidUpdate(obj,prevProps);
    }
  }, [obj.paramGroup,obj.apiData]);

  return <svg ref={svgRef} width={width} height={height} />;
};

export default Circle;
