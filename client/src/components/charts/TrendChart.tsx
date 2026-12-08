import {
  CartesianGrid,
  LabelList,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  LineChart,
  Line,
  XAxis,
  YAxis,
} from 'recharts';

export interface TrendPoint {
  collectionDate: string;
  measuredValue: number;
  lowerLimit?: number | null;
  upperLimit?: number | null;
}

export function TrendChart({
  title,
  unit,
  data,
  lowerLimit,
  upperLimit,
  height = 240,
}: {
  title: string;
  unit: string;
  data: TrendPoint[];
  lowerLimit?: number | null;
  upperLimit?: number | null;
  height?: number;
}) {
  if (!data || data.length === 0) {
    return (
      <div className="flex h-44 items-center justify-center rounded-[4px] border border-[#E6E2DB] bg-[#FAF8F5] text-xs text-[#6B7280]">
        No verified historical data available for {title}.
      </div>
    );
  }

  const values = data.map((d) => d.measuredValue);
  if (lowerLimit !== null && lowerLimit !== undefined) values.push(lowerLimit);
  if (upperLimit !== null && upperLimit !== undefined) values.push(upperLimit);

  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const pad = Math.max((maxVal - minVal) * 0.2, maxVal * 0.1, 0.5);
  const yMin = Math.max(0, Number((minVal - pad).toFixed(2)));
  const yMax = Number((maxVal + pad).toFixed(2));

  return (
    <div className="rounded-[4px] border border-[#E6E2DB] bg-white p-4">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <div>
          <h4 className="text-sm font-medium text-[#1E2630]">{title}</h4>
          <p className="text-xs text-[#6B7280]">
            Unit: {unit}
            {lowerLimit != null && upperLimit != null
              ? `  |  Reference band: ${lowerLimit}–${upperLimit} ${unit}`
              : ''}
          </p>
        </div>
        <span className="text-xs font-medium text-[#1F3A5F] tabular-nums">
          Latest: {data[data.length - 1].measuredValue} {unit}
        </span>
      </div>

      <div style={{ width: '100%', height }}>
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 18, right: 20, bottom: 8, left: 4 }}>
            <CartesianGrid stroke="#EDEAE3" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="collectionDate"
              tick={{ fontSize: 11, fill: '#6B7280' }}
              axisLine={{ stroke: '#E6E2DB' }}
              tickLine={false}
            />
            <YAxis
              domain={[yMin, yMax]}
              tick={{ fontSize: 11, fill: '#6B7280' }}
              axisLine={{ stroke: '#E6E2DB' }}
              tickLine={false}
              width={48}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#FFFFFF',
                border: '1px solid #E6E2DB',
                borderRadius: '4px',
                fontSize: '12px',
              }}
              formatter={(value: unknown) => [`${value} ${unit}`, title]}
            />
            {lowerLimit != null && upperLimit != null && (
              <ReferenceArea
                y1={lowerLimit}
                y2={upperLimit}
                fill="#E3F0EA"
                fillOpacity={0.55}
              />
            )}
            {lowerLimit != null && (
              <ReferenceLine y={lowerLimit} stroke="#2F7D5B" strokeDasharray="3 3" strokeOpacity={0.6} />
            )}
            {upperLimit != null && (
              <ReferenceLine y={upperLimit} stroke="#2F7D5B" strokeDasharray="3 3" strokeOpacity={0.6} />
            )}
            <Line
              type="monotone"
              dataKey="measuredValue"
              stroke="#1F3A5F"
              strokeWidth={2}
              dot={{ r: 3.5, fill: '#2A7F7A', stroke: '#FFFFFF', strokeWidth: 1.5 }}
              activeDot={{ r: 5, fill: '#1F3A5F' }}
              isAnimationActive={false}
            >
              <LabelList
                dataKey="measuredValue"
                position="top"
                offset={8}
                style={{ fontSize: 10, fill: '#1E2630', fontWeight: 500 }}
              />
            </Line>
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
