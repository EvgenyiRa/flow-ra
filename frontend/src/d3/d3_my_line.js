function preParceDann(dateColumn,dateFormat,usedNumColumns,data){
    var parse = d3.timeParse(dateFormat);
    data.forEach(function(d) { 
      d[dateColumn] = parse(d[dateColumn]);
      for (var i = 0, len = usedNumColumns.length; i < len; i += 1) {
        d[usedNumColumns[i]] = +d[usedNumColumns[i]];
      }
    }); 
};


function drawChart(data,dataGroup,timeFormat_v) {
    var svgWidth = 800, svgHeight = 400;
    var margin = { top: 60, right: 55, bottom: 70, left: 55 };
    var width = svgWidth - margin.left - margin.right;
    var height = svgHeight - margin.top - margin.bottom;
    var series= [{yColumn: "Кол-во ЛС/договоров", color: "#ff6600", yAxis: "left"},
                 {yColumn: "Кол-во показаний", color: "#0080ff", yAxis: "right"}
                  ];

    var svg = d3.select('svg#graf_v')
        .attr("width", svgWidth)
        .attr("height", svgHeight);

    // сдвигаем элемент g на 50 и 20
    var g = svg.append("g")
        .attr("transform", "translate(" + margin.left + "," + margin.top + ")");

    // зададим scales (масштабирование), scaleTime так как мы используем дату
    var x = d3.scaleTime()
        .rangeRound([0, width]);

    // зададим scales (масштабирование) по оси Y
    var y = d3.scaleLinear()
        .rangeRound([height, 0]);        

    // Добавление легенды 
    var legend = svg.append("g").attr("class", "legend").attr("height", 40).attr("width", 200)
      .attr("transform", "translate(180,20)");   

      legend.selectAll('rect').data(series).enter()
        .append("rect").attr("y", margin.top-40).attr("x", function(d, i){ return (i-1) *  190+margin.left+20;})
        .attr("width", 10).attr("height", 10)
        .style("fill", function(d) {return d.color; });

      legend.selectAll('text').data(series).enter()
        .append("text").attr("y", margin.top-30).attr("x", function(d, i){ return (i-1) *  190 + margin.left+31;})
        .text(function(d) { return d.yColumn; }); 

    // ф-я domain предназначена для того, что d3 узнал об объеме данных
    // когда они переданы scale функции
    // метод domain min и max значения
    x.domain(d3.extent(data, function(d) { return d.INSDATE }));
    y.domain(d3.extent(data, function(d) { return d.VALUE }));

    //ось х
    g.append("g")
        .attr("transform", "translate(0," + height + ")")
        .call(d3.axisBottom(x).ticks(d3.timeDay,1).tickFormat(d3.timeFormat("%d.%m.%Y")).tickSize(7))
        .selectAll("text")	
            .style("text-anchor", "end")
            .attr("transform", "rotate(-65)")
        /*.select(".domain") удаление отрисовки линии оси х
        .remove()*/;

    //ось у
    g.append("g")
        .call(d3.axisLeft(y))
        .append("text")
        .attr("fill", "#000")
        .attr("transform", "rotate(-90)")
        .attr("y", 6)
        .attr("dy", "0.71em")
        .attr("text-anchor", "end")
        .text("Кол-во");

    // создаем линейнный график
    var line = d3.line()
        // обратите внимание, что мы передаем данные через scale методы (x, y)
        .x(function(d) { return x(d.INSDATE)})
        .y(function(d) { return y(d.VALUE)})

    dataGroup.forEach(function(data, i) {
        //линия графика
        g.append("path")
            .datum(data['values'])
            .attr("fill", "none")
            .attr("stroke", series[i].color)
            .attr("stroke-linejoin", "round")
            .attr("stroke-linecap", "round")
            .attr("stroke-width", 1.7*(dataGroup.length-i*1.7+1))
            .attr("d", line);

        // добавляем отметки к точкам
        g.selectAll(".stroke_"+i)
            .data(data['values'])
            .enter()
            .append("circle")
            .attr("stroke", series[i].color)
            .attr("class", "stroke_"+i)
            .attr("fill", "white")
            .attr("r", 5+1.5*(dataGroup.length-i))
            .attr("cx", function(d) { return x(d.INSDATE); })
            .attr("cy", function(d) { return y(d.VALUE); });

        //подписи точек при наведении
        var labelsContainers = svg.selectAll("g.label_"+i)
                .data(data['values'])
                .enter()
                .append("g")
                .attr("class", "label_"+i)
                .attr("transform", function (d) {
                    var lX = x(d.INSDATE)+margin.left;
                    var lY = y(d.VALUE)+margin.top-5;
                    return "translate(" + lX + ", " + lY + ")";
                })
                .attr("id", function (d, i2) { return "label_"+i+'_'+ i2; })
                .style("display", "none")
                .style("font",'12px "Helvetica Neue", Helvetica, Arial, sans-serif')
            labelsContainers.append("polygon")
                .attr("points", "0,0 -5,-10 -50,-10 -50,-50 50,-50 50,-10 5,-10")
                .style("fill", "#FFFFFF")
                .style("stroke","#A64100")
                .style("stroke-width","3");
            labelsContainers.append("text")
                .attr("id", function (d, i2) { return "date" + i2; })
                .attr("x", "0")
                .attr("y", function (d) {
                    return -35;
                })
                .style("text-anchor", "middle")
                .text(function (d) { return "Дата: " + timeFormat_v(d.INSDATE ); });
            labelsContainers.append("text")
                .attr("id", function (d, i2) { return "value" + i2; })
                .attr("x", "0")
                .attr("y", function (d) {
                    return -15;
                })
                .style("text-anchor", "middle")
                .text(function (d) { return "Кол-во: " + d.VALUE; });
        svg.selectAll(".stroke_"+i).on("mouseenter", function (d, i2) {
            svg.select("#label_"+i+'_'+ i2).style("display", "block").raise();
        })
        svg.selectAll(".stroke_"+i).on("mouseleave", function (d, i2) { 
            svg.select("#label_"+i+'_'+ i2).style("display", "none"); 
        });
    });    
}
