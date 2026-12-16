#!/bin/zsh
cd "$(dirname "$0")"
echo "🚀 Démarrage de Tout Près Abidjan..."
(sleep 1.5 && open "http://127.0.0.1:3000") &
node src/server.js
