/** Bản tiếng Anh của BLOG_POSTS, khóa theo slug. */
import type { BlogPost } from './blogs';

export const BLOG_EN: Record<string, Pick<BlogPost, 'title' | 'summary' | 'readTime' | 'content'>> = {
  'kinh-nghiem-thue-xe-may-du-lich-khong-lo-bi-chat-chem': {
    title: 'Renting a motorbike safely and transparently, from A to Z',
    summary: 'How to check tyres and brakes, photograph the bike before you take it, and pick a rental shop with clearly listed prices.',
    readTime: '5 min read',
    content: [
      {
        heading: '1. Check the bike before you take it',
        paragraphs: [
          'A few minutes spent checking the bike at the counter saves you a lot of trouble later. Make sure the tyres have tread and enough air, squeeze the front and rear brakes, test the high beam, low beam, indicators and brake light, sound the horn and check the mirrors.',
          'If anything seems wrong, such as soft brakes, worn tyres or a dead light, tell the staff right away so they can fix it or swap the bike before you set off.',
        ],
      },
      {
        heading: "2. Photograph or film the bike's condition",
        paragraphs: [
          'Before leaving the station, take photos or a video all around the bike: front, rear, both sides, the dashboard (mileage) and any existing scratches. Include the licence plate so the images are easy to match.',
          'These pictures are clear proof of the condition the bike was in when you received it. They help both sides agree at return and avoid disputes over damage you did not cause.',
        ],
      },
      {
        heading: '3. Check the helmets and accessories',
        paragraphs: [
          'Make sure the number of helmets matches the number of riders, that none are cracked and that the straps are sound. If your package includes raincoats or a phone holder, check that you have them all and note them down so you can return the full set.',
        ],
      },
      {
        heading: '4. Read the deposit and compensation policy',
        paragraphs: [
          'Before you confirm, read the deposit amount, how long the bike is held, how late returns are charged and how scratches, damage or lost accessories are compensated. A transparent rental shop lists these terms clearly and answers your questions directly.',
          'If a term is unclear, ask before you pay rather than waiting until you return the bike.',
        ],
      },
      {
        heading: '5. Keep the handover report',
        paragraphs: [
          'After both sides have inspected the bike, keep a copy of the handover report (paper or digital) together with your photos. When you return the bike, compare it with the report so everything is confirmed quickly and clearly.',
        ],
      },
    ],
  },
  'cung-duong-phuot-da-lat-bang-xe-may-cuc-chill': {
    title: 'Top 5 most beautiful cloud-hunting motorbike routes in Da Lat',
    summary: 'Routes to the Cau Dat tea hills and Mimosa Pass, plus how to choose a scooter that climbs safely and saves fuel.',
    readTime: '7 min read',
    content: [
      {
        heading: '1. Cau Dat tea hills',
        paragraphs: [
          'Cau Dat is a well-known cloud-hunting spot on the outskirts of Da Lat, famous for its rolling green tea hills. The road has many winding and uphill stretches, and the scenery is at its best early in the morning while mist still covers the hills.',
          'Set off early, bring a warm jacket and take the bends slowly, as the road surface can be wet.',
        ],
      },
      {
        heading: '2. Mimosa Pass',
        paragraphs: [
          'Mimosa Pass is a popular route into and out of Da Lat, lined with pine forest and dense vegetation. It is a mountain pass, with many slopes and back-to-back bends.',
          'Going downhill, use both brakes gently and keep a safe distance from the vehicle ahead. Going uphill, choose a bike of 125cc or more for stronger, steadier power.',
        ],
      },
      {
        heading: '3. Langbiang',
        paragraphs: [
          'Langbiang Mountain, north of the city, is a favourite viewpoint for visitors. The road to the foot of the mountain is easy and makes a good day trip.',
          'Go on a clear morning for the best views, and park in the designated area.',
        ],
      },
      {
        heading: '4. Tuyen Lam Lake',
        paragraphs: [
          'Tuyen Lam Lake is a quiet area of water surrounded by pine forest, and the ride there is gentler than the mountain passes. It is a good choice for a slow, relaxed outing, or for watching the early morning clouds over the water.',
        ],
      },
      {
        heading: '5. Prenn Pass',
        paragraphs: [
          'Prenn Pass is the southern gateway to the city, with slopes and many bends through pine forest. It is often foggy, with limited visibility early in the morning and in the evening.',
          'Turn your lights on, slow down, never overtake on blind bends and always check your brakes before entering the pass. A scooter of 125cc or more makes the climb much easier.',
        ],
      },
    ],
  },
  'quy-dinh-bang-lai-va-an-toan-khi-thue-xe-may': {
    title: 'ID and A1/A2 licence rules for renting a motorbike in Vietnam',
    summary: 'What tourists and foreigners need to know about licence verification and motorbike insurance.',
    readTime: '4 min read',
    content: [
      {
        heading: '1. Documents to bring at pickup',
        paragraphs: [
          "When renting, you are usually asked for a citizen ID card (CCCD) or a passport (for foreigners) together with a suitable driver's licence. Bring the originals so staff can compare and verify your details.",
        ],
      },
      {
        heading: '2. Licence class by type of bike',
        paragraphs: [
          "Under the 2024 Law on Road Traffic Order and Safety (effective 01/01/2025), a class A1 licence covers motorcycles up to 125 cm³ or electric motorcycles with motor power up to 11 kW. Motorcycles above 125 cm³ require a class A licence.",
          'So choose a bike that matches the licence you hold. This information is general guidance only.',
        ],
      },
      {
        heading: '3. Notes for foreign visitors',
        paragraphs: [
          "Foreigners need a licence that is recognised in Vietnam, such as an International Driving Permit (IDP) under the 1968 Vienna Convention together with the national licence, or a licence converted as required by law. Exact conditions vary by issuing country.",
        ],
      },
      {
        heading: '4. Check the current rules',
        paragraphs: [
          "Rules may be adjusted by new guidance documents, so check current information with the authorities or ask station staff before booking. Always wear a certified helmet and carry the vehicle's papers on the road.",
        ],
      },
    ],
  },
};
