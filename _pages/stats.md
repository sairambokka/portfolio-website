---
permalink: /stats/
layout: home
title: "Sairam Bokka — Activity"
---
{% include home/stats.html %}
{% include home/data-json.html %}
<script type="module" src="{{ '/assets/js/city.min.js' | relative_url }}?v={{ site.time | date: '%s' }}" onerror="document.getElementById('city').hidden = true"></script>
