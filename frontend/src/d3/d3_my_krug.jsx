function preParceDannKrug(usedNumColumns,data){
    data.forEach(function(d,ind) { 
      for (var i = 0, len = usedNumColumns.length; i < len; i += 1) {
        d[usedNumColumns[i]] = +d[usedNumColumns[i]];
        d['RN'] = ind+1;
      }
    }); 
};


function drawChartKrug(data) {
    /*отступы графика внутри SVG элемента*/
    var chartMargin = {top: 35, right: 30, bottom: 30, left: 30};
    
    
    var svgWidth = 700, svgHeight = 650; 
    
    /*ширина графика*/
    var chartWidth = svgWidth - chartMargin.right - chartMargin.left;

    /*высота графика*/
    var chartHeight = svgHeight - chartMargin.top - chartMargin.bottom;
    
    var radius =  Math.min(chartWidth, chartHeight) / 2; 
    
    var svg = d3.select('svg#graf_v')
        .attr("width", svgWidth)
        .attr("height", svgHeight);

    // Добавление легенды 
    var series= [{yColumn: "Распечатано", color: "rgb(0,0,255)", yAxis: "left"},
                 {yColumn: "К печати", color: "rgb(255,0,0)", yAxis: "right"}
                  ];
    var legend = svg.append("g").attr("class", "legend").attr("height", 40).attr("width", 200)
      .attr("transform", "translate(180,20)");   

      legend.selectAll('rect').data(series).enter()
        .append("rect").attr("y", chartMargin.top-40).attr("x", function(d, i){ return (i-1) *90+chartMargin.left+20;})
        .attr("width", 10).attr("height", 10)
        .style("fill", function(d) {return d.color; });

      legend.selectAll('text').data(series).enter()
        .append("text").attr("y", chartMargin.top-30).attr("x", function(d, i){ return (i-1) *90 + chartMargin.left+31;})
        .text(function(d) { return d.yColumn; }); 

    //Create group element to hold pie chart
    var g = svg.append("g")
        .attr("transform", "translate(" + (chartMargin.left+radius) + "," + (chartMargin.top+radius) + ")") ;

    /*var color = d3.scaleOrdinal(d3.schemeCategory10);*/

    var pie = d3.pie().value(function(d) {
            return d.COUNT_P;
        })
        /*.sort(function(a, b) { 
            var sort_v=0;
            if (a.STATUS>b.STATUS) {
                sort_v=1;
            } 
            else if (a.STATUS<b.STATUS) {
                sort_v=-1;
            } 
            return sort_v; 
        }) не работает*/;

    var path = d3.arc()
        .outerRadius(radius)
        .innerRadius(0);

    var arc = g.selectAll("arc")
        .data(pie(data))
        .enter()
        .append("g");

    arc.append("path")
        .attr("d", path)
        .attr("fill", function(d) { 
            if (d.data.STATUS==1) {
                return 'rgb('+(d.data.RN*1.5)+',0,255)'/*color(d.data.COUNT_P)*/; 
            }
            else {
                return 'rgb(255,0,'+(d.data.RN*1.5)+')'/*color(d.data.COUNT_P)*/; 
            }
        });
        
    arc.on("mouseenter", function (d, i) {
            svg.select("#label" + i).style("display", "block").raise();            
            d3.select(this).raise();
        })
        .on("mouseleave", function (d, i) { 
            svg.select("#label" + i).style("display", "none"); 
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
        .text(function (d) { return "Индекс: " + d.data.NAME; });
    labelsContainers.append("text")
        .attr("id", function (d, i) { return "value" + i; })
        .attr("x", "0")
        .attr("y", function (d) {
            return -15;
        })
        .style("text-anchor", "middle")
        .text(function (d) { return d.data.COUNT+'шт. '+d.data.COUNT_P+'%'; }); 
}
