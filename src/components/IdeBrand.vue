<template>
  <div class="ide-brand">
    <img src="/orange.svg" alt="" />
    <span>大橘的IDE</span>
  </div>
</template>

<style scoped>
.ide-brand {
  display: inline-flex;
  align-items: center;
  gap: .5em;
  font-size: 19px;
  font-weight: 700;
  letter-spacing: .01em;
  white-space: nowrap;
}
img { width: 1.55em; height: 1.55em; }
@media (max-width: 560px) {
  .ide-brand { font-size: 16px; }
}
</style>
