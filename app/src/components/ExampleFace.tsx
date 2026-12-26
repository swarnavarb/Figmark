/** A head and shoulders in a circle, for the made-up people in example pictures. Drawn inside an SVG. */
export function ExampleFace({ x, y, r, n }: { x: number; y: number; r: number; n: number }) {
  const back = ['#FFD166', '#7BDFF2', '#FF8FA3', '#B8F2C8', '#C7B6FF'][n % 5]!;
  const skin = ['#8D5A3B', '#C68A5E', '#A66E48', '#E0AC7E'][n % 4]!;
  const top = ['#3D2C8D', '#E4572E', '#0B7A75', '#F5F0FF', '#D7263D', '#1B4965'][n % 6]!;
  const long = n % 3 === 1;
  return (
    <g transform={`translate(${x} ${y}) scale(${r / 20})`}>
      <circle r="20" fill={back} />
      {long && <path d="M-10-4a10 11 0 0 1 20 0v13h-20z" fill="#2A1B1B" />}
      <path d="M-13.5 14.8a13.5 10 0 0 1 27 0A20 20 0 0 1-13.5 14.8Z" fill={top} />
      <rect x="-3.4" y="2" width="6.8" height="7" rx="3" fill={skin} />
      <circle cy="-2.5" r="8" fill={skin} />
      <path d="M-8.6-2.4a8.6 9 0 0 1 17.2 0c-3-1-5-3.4-6-5.2-2 3-6 5-11.2 5.2Z" fill="#2A1B1B" />
    </g>
  );
}
