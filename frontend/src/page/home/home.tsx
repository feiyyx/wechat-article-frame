import { defineComponent } from 'vue';
import { RouterLink } from 'vue-router';
import UiButton from '../../component/ui/button';
import { useHomePage } from './home.store';
import './home.scss';

export default defineComponent({
	name: 'HomePage',
	setup() {
		const {
			recent,
			recentName,
			startNew,
			editor,
			workspace,
			nameLength,
			updateName,
			connection,
			connectionLabel,
			connectionHint,
			checking,
			checkConnection,
			quickLinks,
		} = useHomePage();
		return () => {
			return (
				<div class="home-page">
					<section class="home-hero" aria-labelledby="workspace-heading">
						<span class="eyebrow">公众号创作 · 从这里开始</span>
						<h1 id="workspace-heading">{workspace.displayName}</h1>
						<p>给好内容，一个更顺手的工作台。</p>
						<div class="home-resume">
							{recent && (
								<RouterLink
									class="ui-button ui-button--primary"
									data-action="resume-edit"
									to={recent.to}
								>
									继续编辑{recent.draft ? '草稿' : '文章'}
									{recentName && ` · ${recentName}`}
								</RouterLink>
							)}
							<UiButton
								variant={recent ? 'secondary' : 'primary'}
								data-action="new-article"
								disabled={editor.writing()}
								onClick={startNew}
							>
								新建文章
							</UiButton>
							<RouterLink to="/articles">文章列表</RouterLink>
							<RouterLink to="/drafts">草稿列表</RouterLink>
						</div>
					</section>
					<section class="connection-panel" aria-label="服务连接状态">
						<div role="status" aria-live="polite">
							<strong>
								<span
									class={[
										'connection-dot',
										`connection-dot--${connection.value}`,
									]}
									aria-hidden="true"
								/>
								{connectionLabel.value}
							</strong>
							<p>{connectionHint.value}</p>
						</div>
						<UiButton
							loading={checking.value}
							onClick={() => {
								return void checkConnection();
							}}
						>
							重新检查
						</UiButton>
					</section>
					<section class="workspace-settings" aria-labelledby="settings-heading">
						<div>
							<h2 id="settings-heading">为你的空间起个名字</h2>
							<p id="name-hint">
								修改后会同步显示在上方，本示例仅在当前页面会话中保留。
							</p>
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
								<UiButton
									onClick={() => {
										return workspace.resetName();
									}}
								>
									恢复默认
								</UiButton>
							</div>
							<span class="field-note" aria-live="polite">
								已输入 {nameLength.value} 个字符
							</span>
						</div>
					</section>
					<section class="feature-section" aria-labelledby="features-heading">
						<h2 id="features-heading">接下来，让创作连起来</h2>
						<div class="feature-grid">
							{quickLinks.map((feature) => {
								return (
									<RouterLink
										class="feature-card"
										key={feature.number}
										to={feature.path}
										aria-label={feature.action}
									>
										<span class="feature-number">{feature.number}</span>
										<h3>
											{feature.label === '文章'
												? '文章列表'
												: feature.label === '模板'
													? '模板列表'
													: feature.label === '草稿'
														? '草稿列表'
														: feature.label}
										</h3>
										<p>{feature.description}</p>
										<span class="feature-action">
											{feature.action} <span aria-hidden="true">→</span>
										</span>
									</RouterLink>
								);
							})}
						</div>
					</section>
					<p class="home-note">
						文章与服务器草稿可在各自列表中查看、继续编辑或恢复；模板可新建、编辑、导入和另存，并应用到文章正文。
					</p>
				</div>
			);
		};
	},
});
