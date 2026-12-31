(() => {
  const sidebar = document.querySelector('.sidebar');
  if (!sidebar) return;
  const items = [['./','⌂　工作台'],['cost-management.html','￥　成本管理'],['purchase-analysis.html','▣　采购管理'],['sales-analysis.html','▥　商品销量分析'],['coupon-analysis.html','◇　优惠券及消费分析'],['order-analysis.html','▤　课消/吧消分析'],['coffee-card-analysis.html','▦　咖啡卡分析'],['bar-marketing-analysis.html','◆　吧台店庆营销分析']];
  const current = location.pathname.split('/').pop() || 'index.html';
  sidebar.innerHTML = '<div class="nav-title">管理中心</div>' + items.map(([href,label]) => `<a class="nav-link${(current === (href === './' ? 'index.html' : href) || (current === 'index.html' && href === './')) ? ' active' : ''}" href="${href}">${label}</a>`).join('');
})();
