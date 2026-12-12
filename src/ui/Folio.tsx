import { memo } from 'react'

/** A folder of two marked ledgers. All illustration and typesetting is local. */
export const Folio = memo(function Folio() {
  return (
    <svg
      className="folio"
      width="500"
      height="370"
      viewBox="0 0 500 370"
      fill="none"
      aria-hidden="true"
      role="presentation"
    >
      <defs>
        <pattern id="dotpad" width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="6.5" cy="6.5" r=".85" fill="#668779" fillOpacity=".37" />
        </pattern>
        <pattern id="paperLines" x="0" width="16" height="3.2" patternUnits="userSpaceOnUse">
          <path d="M0 .5h16" stroke="white" opacity=".58" />
        </pattern>
        <linearGradient id="back" x1="0" x2=".7" y1="0" y2="1">
          <stop stopColor="#398465" />
          <stop offset="1" stopColor="#16593F" />
        </linearGradient>
        <linearGradient id="paper" x1=".2" y1="0" x2=".8" y2=".9">
          <stop stopColor="#fff" />
          <stop offset="1" stopColor="#f6f8f4" />
        </linearGradient>
        <linearGradient id="cover" x1=".1" y1="0" x2=".36" y2="1">
          <stop stopColor="#378a68" />
          <stop offset=".75" stopColor="#1e704e" />
          <stop offset="1" stopColor="#1d6749" />
        </linearGradient>
        <linearGradient id="edge" x1="0" x2=".2" y1="0" y2="1">
          <stop stopColor="#edf4eb" />
          <stop offset="1" stopColor="#c7d7ce" />
        </linearGradient>
        <linearGradient id="band" x1="0" x2="1" y1="0" y2="0">
          <stop stopColor="#154e38" />
          <stop offset=".5" stopColor="#206144" />
          <stop offset="1" stopColor="#103c2c" />
        </linearGradient>
        <radialGradient id="fade">
          <stop stopColor="#fff" />
          <stop offset=".62" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <mask id="soft">
          <ellipse cx="245" cy="193" rx="252" ry="181" fill="url(#fade)" />
        </mask>
        <filter id="sheetShadow" x="-40%" y="-50%" width="190%" height="220%">
          <feDropShadow dx="1" dy="6" stdDeviation="7" floodColor="#142d21" floodOpacity=".15" />
          <feDropShadow dx=".5" dy="1.2" stdDeviation=".8" floodColor="#263d2d" floodOpacity=".14" />
        </filter>
        <filter id="floor" x="-40%" y="-80%" width="200%" height="300%">
          <feGaussianBlur stdDeviation="13" />
        </filter>
        <filter id="grain" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency=".65" numOctaves="3" stitchTiles="stitch" />
        </filter>
        <clipPath id="front">
          <path d="M77 158c-1-7 3-12 10-12h93q8 0 14 6l14 14q6 6 17 6h175q11 0 10 12l-15 119c-1 8-8 13-16 13H111c-8 0-14-5-15-13Z" />
        </clipPath>
      </defs>
      <rect width="500" height="370" fill="url(#dotpad)" mask="url(#soft)" />
      <ellipse cx="250" cy="312" rx="147" ry="13" fill="#082c1d" opacity=".28" filter="url(#floor)" />
      <g className="folio-inside">
        <g transform="rotate(-6 242 194)">
          <path
            d="m86 103 5 191q0 15 17 15h273q15 0 16-13l7-177q0-11-12-11H249l-22-18q-4-4-11-4H99q-13 0-13 17"
            stroke="#1e6648"
            strokeWidth="2"
            fill="url(#back)"
          />
          <path
            d="M89 101q0-12 12-12h114q8 0 15 6l17 14"
            stroke="#98c6ac"
            strokeOpacity=".8"
            strokeWidth="1.5"
          />
          <rect x="105" y="99" width="69" height="4.5" rx="1.5" fill="#b8e0c9" opacity=".8" />
        </g>
        <g className="sheet-b">
          <g transform="rotate(-13 205 165)" filter="url(#sheetShadow)">
            <rect x="130" y="48" width="174" height="221" rx="6" stroke="#d6dfda" fill="url(#paper)" />
            <rect x="145" y="64" width="9" height="9" rx="2" fill="#3c896c" />
            <rect x="159" y="66" width="53" height="5" rx="1.6" fill="#5e7e71" />
            <rect x="145" y="85" width="86" height="3" rx="1.5" fill="#b5c2bc" />
            <rect x="145" y="92" width="68" height="3" rx="1.5" fill="#b5c2bc" />
            <path
              d="M145 107h144M145 119h144M145 131h144M145 143h144M145 155h144M145 167h144M168 107v70M203 107v70"
              stroke="#cbd8d0"
            />
            <g stroke="#a5b9ae" strokeWidth="2.5">
              {[113, 125, 137, 149, 161].map((y) => (
                <path key={y} d={'M149 ' + y + 'h13m10 0h23'} />
              ))}
            </g>
          </g>
        </g>
        <g className="sheet-a">
          <g transform="rotate(9 303 144)" filter="url(#sheetShadow)">
            <rect x="204" y="37" width="179" height="218" rx="5" fill="url(#paper)" stroke="#d1d9d1" />
            <path d="M219 56h61" stroke="#315947" strokeWidth="6" strokeLinecap="round" />
            <path d="M218 67h38m6 0h8" stroke="#b3c1ba" strokeWidth="3" strokeLinecap="round" />
            <path d="M350 57h19m-11 6h11" stroke="#91aa9c" strokeWidth="3" />
            <path
              d="M218 83h151M218 100h151M218 117h151M218 134h151M218 151h151M218 168h151M246 83v88M317 83v88"
              stroke="#d6dfd9"
            />
            <rect x="218" y="100" width="151" height="17" fill="#c6ecd6" opacity=".9" />
            {[91, 108, 125, 142, 159].map((y, i) => (
              <g key={y} strokeWidth="3" strokeLinecap="round" stroke={i === 1 ? '#4e8a68' : '#adbbb3'}>
                <path
                  d={'M224 ' + y + 'h13M254 ' + y + 'h' + [40, 51, 27, 42, 37][i] + 'M338 ' + y + 'h24'}
                />
              </g>
            ))}
            <path d="m321 108 3 3 5-7" stroke="#1f6d49" strokeLinecap="round" strokeWidth="1.6" />
            <path
              d="m330 43v21q0 6 5 6 5 0 5-6V31q0-7-7-7t-7 7v6"
              stroke="#8c9c97"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
            <path
              d="m329.7 43v21q0 5 5 5 5 0 5-5V31q0-7-7-7t-7 7v6"
              stroke="#e4ede6"
              strokeWidth="1.1"
              strokeLinecap="round"
            />
          </g>
        </g>
        <g transform="rotate(-2 256 254)" filter="url(#sheetShadow)">
          <path d="M91 167H408l-12 142q-1 10-14 10H107q-10 0-11-12Z" fill="#103b2d" />
          <path d="M90 157H397q10 0 10 9l-4 55H92Z" fill="url(#edge)" />
          <path d="M89 160H406v9H92Z" fill="url(#paperLines)" />
          <g clipPath="url(#front)">
            <path d="M72 140h347v185H72Z" fill="url(#cover)" />
            <rect x="75" y="145" width="340" height="176" filter="url(#grain)" opacity=".1" />
            <path
              d="M77 158q-1-11 11-11h91q8 0 14 6l14 14q6 6 17 6h171q13 0 14 10"
              stroke="#91cab0"
              strokeWidth="2"
              opacity=".8"
            />
            <path d="M98 304q0 10 15 10h264q15 0 16-9" stroke="#15573f" strokeWidth="1.2" />
            <path d="M362 164h14l-13 159h-13Z" fill="#0f3527" opacity=".25" />
            <path d="M360 164h14l-13 159h-13Z" fill="url(#band)" />
            <path d="m361 164-13 159" stroke="#519475" opacity=".6" strokeWidth="1.1" />
            <rect
              x="118"
              y="208"
              width="122"
              height="64"
              rx="4.5"
              fill="#f4f6ef"
              stroke="#0c4731"
              strokeOpacity=".35"
            />
            <rect x="123" y="213" width="112" height="54" rx="2" stroke="#ccdad0" />
            <text
              x="130"
              y="232"
              fill="#224b37"
              fontSize="12.5"
              fontFamily="Geist, sans-serif"
              fontWeight="620"
              letterSpacing="-.22"
            >
              Subnet Books
            </text>
            <path d="M130 241h97M130 255h97M200 241v14" stroke="#b7c8be" />
            <path d="M131 248h25m5 0h15" stroke="#849e8d" strokeWidth="2.4" strokeLinecap="round" />
            <path
              d="m211 248 3 3 5-6"
              stroke="#1c7457"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        </g>
      </g>
    </svg>
  )
})
