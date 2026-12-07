export const publicScores = [
  {
    id:"fur-elise",
    title:"Für Elise",
    composer:"Ludwig van Beethoven",
    edition:"Stelios Samelis",
    reference:931,
    keywords:"for elise woo 59 bagatelle a minor"
  },
  {
    id:"gymnopedie-1",
    title:"Gymnopédie No. 1",
    composer:"Erik Satie",
    edition:"Evin Robertson",
    reference:37,
    keywords:"gymnopedies first gymnopedie trois gymnopedies d major"
  },
  {
    id:"prelude-in-c",
    title:"Prelude in C major, BWV 846",
    composer:"Johann Sebastian Bach",
    edition:"Tobias Erbsland",
    reference:5,
    keywords:"js bach well tempered clavier prelude no 1 prelude 1"
  }
] as const;

export type PublicScore = (typeof publicScores)[number];

const words = (value:string)=>value.normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase().match(/[a-z0-9]+/g)??[];

export function matchingPublicScores(query:string){
  const terms=words(query);
  return publicScores.filter(piece=>{
    const index=words([piece.title,piece.composer,piece.keywords].join(" "));
    return terms.every(term=>index.some(word=>word.startsWith(term)));
  });
}

export function publicScoresForTitle(title:string){
  const normalizedTitle=words(title).join(" ");
  return publicScores.filter(piece=>{
    const scoreTitle=words(piece.title.split(",")[0]).join(" ");
    return normalizedTitle===scoreTitle||normalizedTitle.startsWith(scoreTitle+" ");
  });
}
