type ToolEntry = readonly [name: string, label: string, description?: string, kind?: "rectangle" | "position" | "text"];

const text = (name: string, label: string, description = "在图表落点后输入文字"): ToolEntry => [name, label, description, "text"];

export const arrowMarkDirections = {
  trainingArrowUp: { x: 0, y: -1, color: "#089981" },
  trainingArrowDown: { x: 0, y: 1, color: "#f23645" },
  trainingArrowLeft: { x: -1, y: 0, color: "#2962ff" },
  trainingArrowRight: { x: 1, y: 0, color: "#2962ff" },
} as const;

export function arrowMarkDirection(name: string) {
  return Object.hasOwn(arrowMarkDirections, name) ? arrowMarkDirections[name as keyof typeof arrowMarkDirections] : undefined;
}

export function isArrowAnnotation(name: string) {
  return name === "trainingArrowMarker" || arrowMarkDirection(name) !== undefined;
}

export const drawingCatalog = [
  { id: "lines", label: "趋势线工具", category: "lines", tools: [
    ["segment", "趋势线"], ["rayLine", "射线"], ["horizontalStraightLine", "水平线"],
    ["straightLine", "延长线"], ["horizontalRayLine", "水平射线", "选取起点，射线向右延伸"], ["verticalStraightLine", "垂直线"],
    ["trainingCrossLine", "十字线"], ["trainingInfoLine", "信息线", "选择起止点，显示涨跌、K 线数量与时间跨度"],
    ["trainingTrendAngle", "趋势角", "选择起止点，显示与水平线的屏幕夹角"],
  ] },
  { id: "channels", label: "通道工具", category: "lines", tools: [
    ["parallelStraightLine", "二线平行通道"], ["priceChannelLine", "三线价格通道"],
    ["trainingRegression", "回归趋势", "选定区间，按收盘价拟合中线与标准差通道"],
    ["trainingFlatChannel", "平顶／平底通道", "先选趋势线的两端，再选水平边的价格"],
    ["trainingDisjointChannel", "非相交平行通道", "先选趋势线的两端，再选另一条平行线的起点"],
    ["trainingPitchfork", "分叉线"], ["trainingSchiff", "席夫分叉线"], ["trainingModifiedSchiff", "改良席夫分叉线"],
    ["trainingInsidePitchfork", "内部分叉线"],
  ] },
  { id: "fibonacci", label: "斐波那契与江恩工具", category: "measurements", tools: [
    ["fibonacciLine", "斐波那契回撤"], ["trainingFibExtension", "趋势斐波那契扩展", "选取起点、终点和回撤点"],
    ["trainingFibChannel", "斐波那契通道"], ["trainingFibTime", "斐波那契时间区间"],
    ["trainingTrendFibTime", "趋势斐波那契时间"], ["trainingFibFan", "斐波那契阻力扇"],
    ["trainingFibArcs", "斐波那契阻力弧"], ["trainingFibCircles", "斐波那契圆"],
    ["trainingFibSpiral", "斐波那契螺旋"], ["trainingFibWedge", "斐波那契楔形"],
    ["trainingPitchfan", "分叉扇"], ["trainingGannBox", "江恩箱"], ["trainingGannSquare", "江恩方形"],
    ["trainingGannFixedSquare", "江恩固定方形"], ["trainingGannFan", "江恩扇"],
  ] },
  { id: "patterns", label: "形态与周期", category: "shapes", tools: [
    ["trainingXABCD", "XABCD 形态"], ["trainingCypher", "Cypher 形态"], ["trainingABCD", "ABCD 形态"],
    ["trainingTrianglePattern", "三角形态"], ["trainingThreeDrives", "三驱动形态"],
    ["trainingHeadShoulders", "头肩形态"], ["trainingWaveImpulse", "艾略特推动浪（1–5）"],
    ["trainingWaveTriangle", "艾略特三角浪（A–E）"], ["trainingWaveCorrection", "艾略特调整浪（ABC）"],
    ["trainingWaveDouble", "艾略特双重组合浪（WXY）"], ["trainingWaveTriple", "艾略特三重组合浪（WXYXZ）"],
    ["trainingCyclicLines", "周期线"], ["trainingTimeCycles", "时间周期"], ["trainingSine", "正弦线"],
  ] },
  { id: "measure", label: "预测与测量", category: "measurements", tools: [
    ["trainingMeasuredMove", "等幅测量（MM）", "先选起点与中点，自动推算等距目标"],
    ["trainingPriceRange", "价格范围"], ["trainingDateRange", "日期范围"], ["trainingDatePriceRange", "日期与价格范围"],
    ["trainingForecast", "价格预测"], ["trainingBarsPattern", "K 线样式", "选择样本的起止点，再选择投射起点"],
    ["trainingGhostFeed", "模拟 K 线路径", "点击添加控制点，双击结束"],
    ["trainingSector", "扇区"], ["trainingAnchoredVWAP", "锚定 VWAP", "从选定 K 线开始计算成交量加权均价"],
    ["trainingVolumeProfile", "固定范围成交量分布", "按 K 线价格区间分摊成交量"],
    ["trainingAnchoredVolumeProfile", "锚定成交量分布", "从选定 K 线至当前 K 线，按价格区间分摊成交量"],
  ] },
  { id: "positions", label: "仓位工具", category: "drawingPositions", tools: [
    ["trainingPosition", "多空仓位", "先画止损区，再选止盈。止盈在区域上方做多，下方做空", "position"],
    ["trainingLongPosition", "多头仓位", "依次选取入场、止损和目标，以多头方向测量", "position"],
    ["trainingShortPosition", "空头仓位", "依次选取入场、止损和目标，以空头方向测量", "position"],
  ] },
  { id: "shapes", label: "几何图形", category: "shapes", tools: [
    ["trainingRectangle", "矩形区域", undefined, "rectangle"], ["trainingRotatedRectangle", "旋转矩形"],
    ["trainingCircle", "圆形"], ["trainingEllipse", "椭圆", "按住 Shift 放置第二点可画圆"], ["trainingTriangle", "三角形"],
    ["trainingPath", "路径", "点击添加节点，双击或按 Esc 完成"], ["trainingPolyline", "多段线", "点回起点闭合；双击、右键或按 Esc 保留开放路径"],
    ["trainingArc", "圆弧"], ["trainingCurve", "曲线"], ["trainingDoubleCurve", "双控点曲线"],
    ["trainingArrow", "箭头", "依次选择箭尾和箭头"],
  ] },
  { id: "notes", label: "画笔", category: "notes", tools: [
    ["brush", "画笔"], ["trainingHighlighter", "荧光笔", "按住并拖动，松开完成"],
  ] },
  { id: "text", label: "文字标记", category: "notes", tools: [
    text("trainingText", "文字标记"),
    text("trainingAnchoredNote", "锚定便笺", "输入内容，再点击视图放置"),
    text("trainingSignpost", "路标", "先选位置，再垂直移动文字框后落点"),
    ["trainingPriceLabel", "价格标签"],
    ["trainingFlag", "旗标"], ["trainingArrowMarker", "箭头标记", "先选箭尾，再选箭头位置"],
    ["trainingArrowUp", "向上标记"], ["trainingArrowDown", "向下标记"],
    ["trainingArrowLeft", "向左标记"], ["trainingArrowRight", "向右标记"],
    text("trainingSymbol", "图标与表情", "选中或输入符号，再点击图表放置"),
    ["trainingImage", "图片", "选择本机图片，再点图上的两个角"],
  ] },
] satisfies ReadonlyArray<{ id: string; label: string; category: string; tools: readonly ToolEntry[] }>;

// Keep saved annotations editable without offering these tools for new drawings.
const legacyAnnotationEntries = [
  text("trainingNote", "便笺"),
  text("trainingCallout", "标注气泡", "先点标注目标和气泡位置，再输入文字"),
  text("trainingComment", "评论"),
  text("trainingPriceNote", "价格便笺", "先选价格，再选标签位置"),
  text("trainingTable", "表格", "先选位置，再输入内容；以逗号分列，可换行"),
  text("trainingPin", "图钉", "点图钉展开便笺，双击编辑内容"),
];
export const drawingEntries = new Map<string, ToolEntry>([
  ...drawingCatalog.flatMap(group => group.tools.map(tool => [tool[0], tool] as const)),
  ...legacyAnnotationEntries.map(tool => [tool[0], tool] as const),
]);
export const drawingCategories = new Map([
  ...drawingCatalog.flatMap(group => group.tools.map(([name]) => [name, group.category] as const)),
  ...legacyAnnotationEntries.map(([name]) => [name, "notes"] as const),
]);
const annotationTools = new Set<string>([
  ...drawingCatalog.find(group => group.id === "text")!.tools.map(([name]) => name),
  ...legacyAnnotationEntries.map(([name]) => name),
]);

export function usesFreeAnnotationPosition(name: string | undefined) {
  return name !== undefined && (annotationTools.has(name) || name === "trainingTextBox" || name === "trainingTextNote");
}

export function drawingHasText(name: string) {
  return drawingEntries.get(name)?.[3] === "text" || name === "trainingTextBox" || name === "trainingTextNote" || isArrowAnnotation(name);
}

export function editDrawingTextOnChart(name: string) {
  return name !== "trainingSymbol" && drawingHasText(name);
}

export function drawingRequiresContentBeforePlacement(name: string) {
  return name === "trainingImage" || name === "trainingSymbol";
}

export function hasSeparateAnnotationAnchor(name: string) {
  return name === "trainingCallout" || name === "trainingSignpost" || name === "trainingPriceNote";
}

export function annotationNeedsShapeHandles(name: string) {
  return hasSeparateAnnotationAnchor(name) || name === "trainingImage" || name === "trainingTextBox" || name === "trainingArrowMarker";
}
