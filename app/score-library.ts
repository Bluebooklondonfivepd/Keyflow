export type PublicScore = {
  id:string;
  title:string;
  composer:string;
  edition:string;
  reference:number;
  keywords:string;
  aliases?:string[];
  cover?:boolean;
};

export const publicScores: PublicScore[] = [
  {
    id:"fur-elise",
    title:"Für Elise",
    composer:"Ludwig van Beethoven",
    edition:"Stelios Samelis",
    reference:931,
    cover:true,
    keywords:"for elise woo 59 bagatelle a minor"
  },
  {
    id:"gymnopedie-1",
    title:"Gymnopédie No. 1",
    composer:"Erik Satie",
    edition:"Evin Robertson",
    reference:37,
    cover:true,
    keywords:"gymnopedies first gymnopedie trois gymnopedies d major"
  },
  {
    id:"prelude-in-c",
    title:"Prelude in C major, BWV 846",
    composer:"Johann Sebastian Bach",
    edition:"Tobias Erbsland",
    reference:5,
    cover:true,
    keywords:"js bach well tempered clavier prelude no 1 prelude 1"
  },
  {
    "id": "clair-de-lune",
    "title": "Clair de Lune",
    "composer": "Claude Debussy",
    "edition": "Keith OHara",
    "reference": 1778,
    "keywords": "suite bergamasque l 75 debussy moonlight",
    "aliases": []
  },
  {
    "id": "turkish-march",
    "title": "Rondo alla Turca",
    "composer": "Wolfgang Amadeus Mozart",
    "edition": "Rune Zedeler and Chris Sawer",
    "reference": 108,
    "keywords": "turkish march turkish rondo k 331 kv 331 alla turca",
    "aliases": [
      "Turkish March",
      "Turkish Rondo"
    ]
  },
  {
    "id": "arabesque-1",
    "title": "Arabesque No. 1",
    "composer": "Claude Debussy",
    "edition": "Keith OHara",
    "reference": 1777,
    "keywords": "premiere arabesque first arabesque deux arabesques l 66 e major",
    "aliases": [
      "Première Arabesque",
      "First Arabesque"
    ]
  },
  {
    "id": "chopin-prelude-4",
    "title": "Prelude in E minor, Op. 28 No. 4",
    "composer": "Frédéric Chopin",
    "edition": "Magnus Lewis-Smith",
    "reference": 468,
    "keywords": "chopin prelude no 4 op 28 no 4 suffocation",
    "aliases": [
      "Prelude in E minor",
      "Suffocation Prelude"
    ]
  },
  {
    "id": "prelude-in-c-minor",
    "title": "Prelude in C minor, BWV 847",
    "composer": "Johann Sebastian Bach",
    "edition": "Davide Castellone",
    "reference": 550,
    "keywords": "well tempered clavier prelude no 2 bach bwv 847",
    "aliases": [
      "Prelude in C minor",
      "BWV 847 Prelude"
    ]
  },
  {
    "id": "gymnopedie-2",
    "title": "Gymnopédie No. 2",
    "composer": "Erik Satie",
    "edition": "Evin Robertson",
    "reference": 38,
    "keywords": "gymnopedies second gymnopedie trois gymnopedies",
    "aliases": [
      "Second Gymnopédie"
    ]
  }
];

const words = (value:string)=>value.normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase().match(/[a-z0-9]+/g)??[];

export function matchingPublicScores(query:string){
  const terms=words(query);
  return publicScores.filter(piece=>{
    const index=words([piece.title,piece.composer,piece.keywords].join(" "));
    return terms.every(term=>index.some(word=>word.startsWith(term)));
  });
}

export function publicScoresForTitle(title:string){
  const normalizedTitle=" "+words(title).join(" ")+" ";
  return publicScores.filter(piece=>{
    const titles=[piece.title.split(",")[0],...(piece.aliases??[])];
    return titles.some(name=>normalizedTitle.includes(" "+words(name).join(" ")+" "));
  });
}
