const samples = [
  ['tt0816692', 'Csillagok között', 'Interstellar', 2014, 'interstellar', ['Sci-fi', 'Kaland'],
    [['2160p', 'hu', 62.4, 248], ['1080p', 'hu', 18.2, 176], ['1080p', 'en', 12.8, 91], ['720p', 'hu', 6.4, 56]]],
  ['tt15239678', 'Dűne: Második rész', 'Dune: Part Two', 2024, 'dune-2', ['Sci-fi', 'Kaland'],
    [['2160p', 'hu', 48.2, 277], ['1080p', 'hu', 15.4, 142], ['1080p', 'en', 13.6, 86]]],
  ['tt15398776', 'Oppenheimer', 'Oppenheimer', 2023, 'oppenheimer', ['Dráma'],
    [['2160p', 'hu', 76.4, 211], ['1080p', 'en', 19.7, 161], ['720p', 'hu', 8.3, 74]]],
  ['tt1856101', 'Szárnyas fejvadász 2049', 'Blade Runner 2049', 2017, 'blade-runner', ['Sci-fi'],
    [['2160p', 'en', 52.1, 102], ['1080p', 'hu', 16.5, 97]]],
  ['tt1375666', 'Eredet', 'Inception', 2010, 'inception', ['Sci-fi', 'Akció'],
    [['2160p', 'hu', 44.8, 145], ['1080p', 'hu', 17.7, 122], ['1080p', 'en', 11.8, 68]]],
  ['tt2543164', 'Érkezés', 'Arrival', 2016, 'arrival', ['Sci-fi', 'Dráma'],
    [['1080p', 'hu', 11.2, 98], ['720p', 'en', 5.5, 51]]],
  ['tt1160419', 'Dűne', 'Dune', 2021, 'dune', ['Sci-fi', 'Kaland'],
    [['2160p', 'hu', 51.2, 196], ['1080p', 'en', 14.5, 108]]],
  ['tt0468569', 'A sötét lovag', 'The Dark Knight', 2008, 'the-dark-knight', ['Akció'],
    [['2160p', 'hu', 60.3, 134], ['1080p', 'en', 18.2, 85]]],
  ['tt3659388', 'Mentőexpedíció', 'The Martian', 2015, 'the-martian', ['Sci-fi', 'Kaland'],
    [['1080p', 'hu', 14.2, 97], ['720p', 'en', 6.5, 36]]],
  ['tt1392190', 'Mad Max: A harag útja', 'Mad Max: Fury Road', 2015, 'mad-max', ['Akció'],
    [['2160p', 'hu', 42.8, 157], ['1080p', 'en', 16.2, 77]]],
  ['tt6751668', 'Élősködők', 'Parasite', 2019, 'parasite', ['Dráma', 'Thriller'],
    [['1080p', 'en', 13.5, 112], ['720p', 'hu', 6.2, 52]]],
  ['tt2582802', 'Whiplash', 'Whiplash', 2014, 'whiplash', ['Dráma'],
    [['1080p', 'hu', 11.6, 71], ['1080p', 'en', 10.4, 34]]],
];

// Tomatometer snapshots from the films' Rotten Tomatoes pages.
const demoScores = [73, 92, 93, 88, 86, 94, 83, 94, 91, 97, 99, 94];
const demoRatingSlugs = ['interstellar_2014', 'dune_part_two', 'oppenheimer_2023', 'blade_runner_2049',
  'inception', 'arrival_2016', 'dune_2021', 'the_dark_knight', 'the_martian', 'mad_max_fury_road',
  'parasite_2019', 'whiplash_2014'];

const number = new Intl.NumberFormat('hu-HU');

export const demo = samples.map(([imdbId, title, originalTitle, year, art, genres, releases], index) => ({
  key: imdbId,
  rottenTomatoes: demoScores[index],
  rottenTomatoesUrl: `https://www.rottentomatoes.com/m/${demoRatingSlugs[index]}`,
  imdbId,
  title,
  originalTitle,
  year: String(year),
  poster: `/art/${art}.jpg`,
  backdrop: index === 0 ? '/art/interstellar-wide.jpg' : null,
  overview: index === 0
    ? 'Egy maroknyi felfedező útnak indul a csillagok közé, hogy új otthont találjon az emberiségnek.'
    : '',
  genres,
  versions: releases.map(([resolution, language, size, seeders], variant) => ({
    id: `demo-${index}-${variant}`,
    name: `${originalTitle.replaceAll(' ', '.')}.${year}.${resolution}.BluRay.${language === 'hu' ? 'HUN' : 'ENG'}`,
    resolution,
    language,
    size: `${number.format(size)} GB`,
    seeders,
  })),
}));
