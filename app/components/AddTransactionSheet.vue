<script setup lang="ts">
/** The layout-level "Add transaction" sheet. */
const { isOpen, close } = useAddTransaction()

async function onSaved() {
  close()
  // Every page shows figures a new transaction changes; re-read what is on screen.
  await refreshNuxtData()
}
</script>

<template>
  <SideSheet :open="isOpen" label="Add transaction" @close="close">
    <h2 class="j-h2" style="margin: 8px 0 28px">Add a transaction</h2>
    <TransactionForm @saved="onSaved" />
  </SideSheet>
</template>
