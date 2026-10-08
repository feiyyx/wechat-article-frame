import { defineComponent } from 'vue';
import { useHomePage } from './home.store';
import './home.scss';

const features = [
  { number: '01', title: '文章编辑', text: '专注内容，把文字与排版放在一起。' },
  { number: '02', title: '排版模板', text: '保存常用结构，让下一次创作更轻松。' },
  { number: '03', title: '手机预览', text: '在桌面检查文章的手机阅读效果。' },
];

export default defineComponent({
  name: 'HomePage',
  setup() {
    const {
      workspace,
      nameLength,
      updateName,
      connection,
      connectionLabel,
      connectionHint,
      checking,
      checkConnection,
    } = useHomePage();
    return () => (
      <div class="home-page">
        <section class="home-hero" aria-labelledby="workspace-heading">
          <span class="eyebrow">公众号创作 · 从这里开始</span>
          <h1 id="workspace-heading">{workspace.displayName}</h1>
          <p>给好内容，一个更顺手的工作台。</p>
          <span class="phase-badge">基础页面已就绪 · 编辑功能开发中</span>
        </section>
        <section class="connection-panel" aria-label="服务连接状态">
          <div role="status" aria-live="polite">
            <strong>
              <span
                class={['connection-dot', `connection-dot--${connection.value}`]}
                aria-hidden="true"
              />
              {connectionLabel.value}
            </strong>
            <p>{connectionHint.value}</p>
          </div>
          <button
            class="button-secondary"
            type="button"
            disabled={checking.value}
            onClick={() => void checkConnection()}
          >
            {checking.value ? '检查中…' : '重新检查'}
          </button>
        </section>
        <section class="workspace-settings" aria-labelledby="settings-heading">
          <div>
            <h2 id="settings-heading">为你的空间起个名字</h2>
            <p id="name-hint">修改后会同步显示在上方，本示例仅在当前页面会话中保留。</p>
          </div>
          <div class="name-field">
            <label for="workspace-name">空间名称</label>
            <div class="name-controls">
              <input
                id="workspace-name"
                value={workspace.name}
                onInput={updateName}
                maxlength={30}
                aria-describedby="name-hint"
                autocomplete="off"
              />
              <button class="button-secondary" type="button" onClick={() => workspace.resetName()}>
                恢复默认
              </button>
            </div>
            <span class="field-note" aria-live="polite">
              已输入 {nameLength.value} 个字符
            </span>
          </div>
        </section>
        <section class="feature-section" aria-labelledby="features-heading">
          <h2 id="features-heading">接下来，让创作连起来</h2>
          <div class="feature-grid">
            {features.map((feature) => (
              <article class="feature-card" key={feature.number}>
                <span class="feature-number">{feature.number}</span>
                <h3>{feature.title}</h3>
                <p>{feature.text}</p>
                <span class="feature-status">即将支持</span>
              </article>
            ))}
          </div>
        </section>
        <p class="home-note">文章保存、模板管理与手机预览将在后续版本逐步接入。</p>
      </div>
    );
  },
});
