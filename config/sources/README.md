# Your sources

The sites this installation follows. **Empty in the repository**: you choose your own.

- With the dashboard: open *Hjemmesider / Websites* and pick from the suggestions for your
  country (`config/catalog/<country>/`), or add any site from its address. Your choice is
  saved in your own D1 database, not here.
- Without the dashboard: copy adapters from `config/catalog/<country>/` into this folder,
  e.g. `cp config/catalog/dk/kereby.yaml config/sources/`, and deploy the Worker.

Files here are bundled into the Worker at build time and are only used until sources are
saved in the dashboard.
