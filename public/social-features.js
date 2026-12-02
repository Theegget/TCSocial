(() => {
  const page = location.pathname.match(/^\/(drafts|communities)(?:\/([a-z0-9-]+))?\/?$/);
  if (!page) return;
  const [, feature, slug] = page;
  const main = document.querySelector("#feed");
  const heading = document.querySelector("#page-title");
  const recommendations = document.querySelector("#recommendations");
  if (recommendations) recommendations.hidden = true;
  const esc = escapeHtml;
  const labelFor = role => role === "pending" ? "Membership requested" : role === "banned" ? "Banned" : role;
  const draftPath = "/api/drafts";
  const communitiesPath = "/api/communities";
  const communityPath = slug ? communitiesPath + "/" + slug : communitiesPath;

  function signedIn() {
    return Boolean(localStorage.getItem("tc_social_access_token"));
  }

  async function request(path, method = "GET", data) {
    const token = localStorage.getItem("tc_social_access_token");
    const response = await fetch(path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        accept: "application/json",
        ...(token ? { authorization: "Bearer " + token } : {}),
        ...(data === undefined || data instanceof FormData ? {} : { "content-type": "application/json" })
      },
      body: data === undefined || data instanceof FormData ? data : JSON.stringify(data)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.message || "The action could not be completed.");
    return body;
  }

  function action(label, name, value = "") {
    return '<button type="button" data-feature-action="' + name + '" data-value="' + esc(value) + '">' + esc(label) + '</button>';
  }

  function signIn() {
    return '<a href="#" data-tc-signin>Sign in with TC</a>';
  }

  function header(title, body) {
    heading.textContent = title;
    main.innerHTML = '<section class="profile-card social-feature"><div class="feature-links"><a href="/">Home</a><a href="/communities">Communities</a><a href="/drafts">Drafts</a></div><div id="feature-content">' + body + '</div><p id="feature-status" role="status"></p></section>';
  }

  function status(message) {
    const output = document.querySelector("#feature-status");
    if (output) output.textContent = message;
  }

  function draftEditor(draft, identities) {
    const browserDraft = draft.id ? "" : localStorage.getItem(postDraftKey()) || "";
    const selected = String(draft.author_page_id ?? "");
    const choices = identities.map(identity => '<option value="' + esc(identity.id) + '"' +
      (String(identity.id) === selected ? " selected" : "") + '>' + esc(identity.display_name || identity.username) + '</option>');
    if (selected && !identities.some(identity => String(identity.id) === selected)) {
      choices.push('<option value="' + esc(selected) + '" selected>Current page</option>');
    }
    const files = draft.files || [];
    const attachmentEditor = draft.id ? '<div class="feature-list">' + files.map(file => '<article>' + esc(file.name) +
      '<div class="feature-actions">' + action("Download", "download-draft-file", file.id) +
      action("Remove", "remove-draft-file", file.id) + '</div></article>').join("") + '</div>' +
      (files.length < 4 ? '<form data-feature-form="draft-file" data-id="' + esc(draft.id) +
        '"><label>Attachment<input name="file" type="file" required></label><button type="submit">Attach file</button></form>' : "") : '';
    return '<form data-feature-form="draft" data-id="' + esc(draft.id || "") + '"><label>Post as<select name="author_page_id">' +
      choices.join("") + '</select></label><label>Draft text<textarea name="content" maxlength="2000">' + esc(draft.content ?? browserDraft) +
      '</textarea></label><button type="submit">' + (draft.id ? "Save changes" : "Save draft") + '</button>' +
      (draft.id ? action("New draft", "new-draft") : "") + '</form>' + attachmentEditor;
  }

  async function showDrafts(editId, unsaved) {
    if (!signedIn()) {
      header("Drafts", '<p>' + signIn() + ' to manage saved drafts.</p>');
      return;
    }
    const [{ drafts }, { identities }] = await Promise.all([
      request(draftPath),
      request("/api/identities").catch(() => ({ identities: [{ id: "", display_name: "Personal profile" }] }))
    ]);
    const draft = drafts.find(item => item.id === editId);
    header("Drafts", draftEditor(draft ? { ...draft, ...unsaved } : {}, identities) + (drafts.length ? '<div class="feature-list">' + drafts.map(item =>
      '<article><p class="feature-post">' + esc(item.content || "Untitled draft") + '</p><small>Saved ' + esc(time(item.updated_at)) +
      (item.files.length ? " · " + item.files.length + (item.files.length === 1 ? " attachment" : " attachments") : "") +
      '</small><div class="feature-actions">' + action("Edit", "edit-draft", item.id) + action("Publish", "publish-draft", item.id) +
      action("Delete", "delete-draft", item.id) + '</div></article>').join("") + '</div>' : '<p>No saved drafts yet.</p>'));
    if (draft) main.querySelector('[name="content"]').focus();
  }

  async function downloadDraftFile(draftId, fileId) {
    const token = localStorage.getItem("tc_social_access_token");
    const response = await fetch(draftPath + "/" + draftId + "/files/" + fileId, {
      headers: { authorization: "Bearer " + token }, cache: "no-store", credentials: "same-origin"
    });
    if (!response.ok) throw new Error("Attachment could not be downloaded.");
    const link = document.createElement("a");
    const downloadUrl = URL.createObjectURL(await response.blob());
    const fileName = response.headers.get("content-disposition")?.split("UTF-8''")[1];
    link.href = downloadUrl;
    link.download = fileName ? decodeURIComponent(fileName) : "attachment";
    link.click();
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
  }

  function settingsForm(community) {
    const editing = Boolean(community);
    const values = community || {};
    return '<details><summary>' + (editing ? "Community settings" : "Create a community") + '</summary><form data-feature-form="' +
      (editing ? "settings" : "community") + '"><label>Name<input name="name" maxlength="80" required value="' + esc(values.name) + '"></label>' +
      (editing ? "" : '<label>Address<input name="slug" maxlength="32" pattern="[a-z0-9][a-z0-9-]{1,30}[a-z0-9]" placeholder="community-name" required></label>') +
      '<label>Description<textarea name="description" maxlength="500">' + esc(values.description) + '</textarea></label>' +
      '<label>Visibility<select name="visibility"><option value="private">Private · Join requests require approval</option><option value="public"' +
      (values.visibility === "public" ? " selected" : "") + '>Public · Anyone can read, members can post</option></select></label><button type="submit">' +
      (editing ? "Save settings" : "Create community") + '</button></form></details>';
  }

  function postList(posts, role) {
    return posts.map(post => '<article><a href="/@' + encodeURIComponent(post.username) + '">@' + esc(post.username) + '</a> <small>' +
      esc(time(post.created_at)) + '</small><p class="feature-post">' + esc(post.content) + '</p>' +
      (post.own || role === "owner" || role === "moderator" ? action("Remove post", "remove-post", post.id) : "") + '</article>').join("");
  }

  async function showCommunity() {
    const { community, posts, before } = await request(communityPath);
    const { role } = community;
    const moderator = role === "owner" || role === "moderator";
    const member = moderator || role === "member";
    const membership = !signedIn() ? signIn() : role === "banned" ? '<p>Banned</p>' :
      role === "owner" ? "" : role === "pending" ? action("Cancel join request", "leave") :
      member ? action("Leave community", "leave") :
      action(community.visibility === "private" ? "Request to join" : "Join community", "join");
    const postsMarkup = !community.can_read ? '<p>' + (role === "banned" ? "A moderator has restricted your access." : "Join this private community to read posts.") +
      '</p>' : (member ? '<form data-feature-form="post"><label>Write a post<textarea name="content" maxlength="2000" required></textarea></label><button type="submit">Publish</button></form>' : "") +
      '<div id="feature-post-list" class="feature-list">' + (posts.length ? postList(posts, role) : "<p>No community posts yet.</p>") + '</div>' +
      (before ? action("Load more posts", "more-posts", before) : "");
    header(community.name || slug, '<p>' + esc(community.description) + '</p><p>' + (community.visibility === "private" ? "Private" : "Public") +
      (role ? " · " + esc(labelFor(role)) : "") + '</p><div class="feature-actions">' + membership + '</div>' +
      (role === "owner" ? settingsForm(community) : "") +
      (moderator ? '<details id="feature-members"><summary>Manage members</summary><div id="feature-member-list"></div></details>' : "") + postsMarkup);
    main.querySelector("#feature-members")?.addEventListener("toggle", event => {
      if (event.target.open) showMembers(role).catch(error => status(error.message));
    });
  }

  async function showMembers(role) {
    const { members } = await request(communityPath + "/members");
    const output = main.querySelector("#feature-member-list");
    if (!output) return;
    output.innerHTML = members.length ? '<div class="feature-list">' + members.map(member => {
      const byRole = {
        pending: [["Approve", "approve"], ["Reject", "reject"]],
        member: [["Ban", "ban"], ...(role === "owner" ? [["Promote to moderator", "promote"]] : [])],
        moderator: role === "owner" ? [["Remove moderator role", "demote"]] : [],
        banned: [["Unban", "unban"]]
      };
      return '<article><strong>@' + esc(member.username) + '</strong> <small>' + esc(member.status) +
        '</small><div class="feature-actions">' + byRole[member.status].map(([label, operation]) =>
        action(label, "member-" + operation, member.username)).join("") + "</div></article>";
    }).join("") + "</div>" : "<p>No members or requests.</p>";
  }

  async function showCommunities() {
    if (slug) return showCommunity();
    const { communities } = await request(communitiesPath);
    header("Communities", (signedIn() ? settingsForm() : '<p>' + signIn() + ' to create or join a community.</p>') +
      (communities.length ? '<div class="feature-list">' + communities.map(community => '<article><a href="/communities/' +
        encodeURIComponent(community.slug) + '">' + esc(community.name) + '</a> <small>' + esc(community.visibility) +
        '</small><p>' + esc(community.description) + '</p></article>').join("") + '</div>' : '<p>No communities to show.</p>'));
  }

  main.addEventListener("submit", async event => {
    const form = event.target;
    const type = form.dataset.featureForm;
    if (!type) return;
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    status("");
    try {
      const fields = Object.fromEntries(new FormData(form));
      if (type === "draft-file") {
        const id = form.dataset.id;
        const unsaved = Object.fromEntries(new FormData(main.querySelector('[data-feature-form="draft"]')));
        await request(draftPath + "/" + id + "/files", "POST", new FormData(form));
        await showDrafts(id, unsaved);
        status("Attachment saved.");
      } else if (type === "draft") {
        const id = form.dataset.id;
        const { draft } = await request(id ? draftPath + "/" + id : draftPath, id ? "PUT" : "POST", fields);
        if (!id) clearPublishedPostDraft(postDraftKey(), form.elements.content.value);
        await showDrafts(draft.id);
        status("Draft saved.");
      } else if (type === "community") {
        const result = await request(communitiesPath, "POST", fields);
        location.assign("/communities/" + encodeURIComponent(result.slug));
      } else if (type === "settings") {
        await request(communityPath, "PATCH", fields);
        await showCommunity();
        status("Settings saved.");
      } else if (type === "post") {
        await request(communityPath + "/posts", "POST", fields);
        await showCommunity();
        status("Post published.");
      }
    } catch (error) {
      status(error.message);
    } finally {
      button.disabled = false;
    }
  });

  main.addEventListener("click", async event => {
    const button = event.target.closest("[data-feature-action]");
    if (!button) return;
    const type = button.dataset.featureAction;
    const value = button.dataset.value;
    button.disabled = true;
    status("");
    try {
      if (type === "edit-draft" || type === "new-draft") {
        await showDrafts(value);
      } else if (type === "publish-draft") {
        if (!window.confirm("Publish this draft to your profile?")) return;
        await request(draftPath + "/" + value + "/publish", "POST");
        await showDrafts();
        status("Draft published.");
      } else if (type === "delete-draft") {
        if (!window.confirm("Delete this draft?")) return;
        await request(draftPath + "/" + value, "DELETE");
        await showDrafts();
        status("Draft deleted.");
      } else if (type === "download-draft-file" || type === "remove-draft-file") {
        const editor = main.querySelector('[data-feature-form="draft"]');
        const id = editor.dataset.id;
        if (type === "download-draft-file") {
          await downloadDraftFile(id, value);
        } else {
          const unsaved = Object.fromEntries(new FormData(editor));
          await request(draftPath + "/" + id + "/files/" + value, "DELETE");
          await showDrafts(id, unsaved);
          status("Attachment removed.");
        }
      } else if (type === "join" || type === "leave") {
        await request(communityPath + "/membership", type === "join" ? "POST" : "DELETE");
        await showCommunity();
      } else if (type === "remove-post") {
        if (!window.confirm("Remove this community post?")) return;
        await request(communityPath + "/posts/" + value, "DELETE");
        await showCommunity();
        status("Post removed.");
      } else if (type === "more-posts") {
        const data = await request(communityPath + "?before=" + encodeURIComponent(value));
        main.querySelector("#feature-post-list").insertAdjacentHTML("beforeend", postList(data.posts, data.community.role));
        if (data.before) button.dataset.value = data.before;
        else button.remove();
      } else if (type.startsWith("member-")) {
        const operation = type.slice(7);
        if (operation === "ban" && !window.confirm("Ban @" + value + " from this community?")) return;
        await request(communityPath + "/members", "POST", { action: operation, username: value });
        const { community } = await request(communityPath);
        await showMembers(community.role);
        status("Membership updated.");
      }
    } catch (error) {
      status(error.message);
    } finally {
      button.disabled = false;
    }
  });

  header(feature === "drafts" ? "Drafts" : "Communities", '<p>Loading…</p>');
  (feature === "drafts" ? showDrafts() : showCommunities()).catch(error => {
    document.querySelector("#feature-content").textContent = "";
    status(error.message);
  });
})();
