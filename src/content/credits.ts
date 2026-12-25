/**
 * Whose work this site is made of. The page /credits shows all of it, and most of these licences ask for that.
 * Add a line here with every new picture or source.
 */
export interface Credit {
  /** What it shows on the site. */
  what: string
  title: string
  author: string
  licence: string
  licenceUrl: string
  source: string
}

/** The data that the map of the road and the evening over Tbilisi are built from. Both are my own renders. */
export const DATA: Credit[] = [
  {
    what: 'Streets, houses, water, the road',
    title: 'OpenStreetMap',
    author: '© OpenStreetMap contributors',
    licence: 'ODbL',
    licenceUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
    source: 'https://www.openstreetmap.org/copyright',
  },
  {
    what: 'Woods, fields and towns',
    title: 'WorldCover 10 m 2021',
    author: '© ESA WorldCover project, contains modified Copernicus Sentinel data',
    licence: 'CC BY 4.0',
    licenceUrl: 'https://creativecommons.org/licenses/by/4.0',
    source: 'https://esa-worldcover.org/en',
  },
  {
    what: 'The colour of the ground',
    title: 'Sentinel-2 Level-2A, summers of 2023 and 2024',
    author: 'Contains modified Copernicus Sentinel data 2023–2024',
    licence: 'Free and open',
    licenceUrl: 'https://sentinel.esa.int/documents/247904/690755/Sentinel_Data_Legal_Notice',
    source: 'https://registry.opendata.aws/sentinel-2-l2a-cogs/',
  },
  {
    what: 'The height of the land',
    title: 'Terrain Tiles on AWS Open Data',
    author: 'SRTM and others, courtesy of the U.S. Geological Survey',
    licence: 'Open data',
    licenceUrl: '',
    source: 'https://registry.opendata.aws/terrain-tiles/',
  },
]

/** David and the wall he stands in front of. */
export const MATERIALS: Credit[] = [
  {
    what: 'David',
    title: '3D scan of the plaster cast KAS2232, after Michelangelo',
    author: 'SMK, National Gallery of Denmark',
    licence: 'Public domain',
    licenceUrl: '',
    source: 'https://commons.wikimedia.org/wiki/File:Michelangelo_Buonarroti,_Hoved_fra_statuen_af_David,_,_KAS2232,_Statens_Museum_for_Kunst,_3D_model.stl',
  },
  {
    what: 'The wall',
    title: 'Painted Plaster Wall',
    author: 'Amal Kumar',
    licence: 'CC0',
    licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    source: 'https://polyhaven.com/a/painted_plaster_wall',
  },
  {
    what: 'The relief of the wall',
    title: 'Clay Plaster',
    author: 'Amal Kumar',
    licence: 'CC0',
    licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    source: 'https://polyhaven.com/a/clay_plaster',
  },
]
