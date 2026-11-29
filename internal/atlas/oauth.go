package atlas

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
)

const githubCallbackPath = "/api/auth/github/callback"

func (api *API) githubStart(w http.ResponseWriter, r *http.Request) {
	if api.GitHubID == "" || api.GitHubSecret == "" {
		fail(w, ErrMissing)
		return
	}
	actor, _, err := api.user(r)
	if err != nil {
		fail(w, err)
		return
	}
	if actor.ID == "" {
		http.Redirect(w, r, "/atlas/experiment", http.StatusSeeOther)
		return
	}
	state, verifier := NewID(), NewID()+NewID()
	sum := sha256.Sum256([]byte(verifier))
	api.setCookie(w, "atlas_oauth", state+"."+verifier+"."+actor.ID, githubCallbackPath, 300)
	parameters := url.Values{
		"client_id": {api.GitHubID}, "redirect_uri": {api.Origin + githubCallbackPath},
		"state": {state}, "code_challenge_method": {"S256"},
		"code_challenge": {base64.RawURLEncoding.EncodeToString(sum[:])},
	}
	http.Redirect(w, r, "https://github.com/login/oauth/authorize?"+parameters.Encode(), http.StatusSeeOther)
}

func (api *API) githubCallback(w http.ResponseWriter, r *http.Request) {
	if api.GitHubID == "" || api.GitHubSecret == "" {
		fail(w, ErrMissing)
		return
	}
	cookie, cookieErr := r.Cookie("atlas_oauth")
	api.setCookie(w, "atlas_oauth", "", githubCallbackPath, -1)
	actor, token, err := api.user(r)
	code := r.URL.Query().Get("code")
	if cookieErr != nil || err != nil || code == "" || actor.ID == "" {
		http.Redirect(w, r, "/atlas/experiment?auth=failed", http.StatusSeeOther)
		return
	}
	parts := strings.Split(cookie.Value, ".")
	if len(parts) != 3 || parts[0] != r.URL.Query().Get("state") || actor.ID != parts[2] {
		http.Redirect(w, r, "/atlas/experiment?auth=failed", http.StatusSeeOther)
		return
	}
	profile, err := api.githubProfile(r.Context(), code, parts[1])
	if err == nil {
		token, err = api.Store.LinkGitHub(r.Context(), actor, token, "@"+profile.Login, profile.ID)
	}
	if err != nil {
		http.Redirect(w, r, "/atlas/experiment?auth=failed", http.StatusSeeOther)
		return
	}
	api.setCookie(w, "atlas_session", token, "/", 7*24*3600)
	http.Redirect(w, r, "/atlas/experiment", http.StatusSeeOther)
}

type githubUser struct {
	ID    int64  `json:"id"`
	Login string `json:"login"`
}

func (api *API) githubProfile(ctx context.Context, code, verifier string) (githubUser, error) {
	form := url.Values{
		"client_id": {api.GitHubID}, "client_secret": {api.GitHubSecret}, "code": {code},
		"redirect_uri": {api.Origin + githubCallbackPath}, "code_verifier": {verifier},
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://github.com/login/oauth/access_token", strings.NewReader(form.Encode()))
	if err != nil {
		return githubUser{}, err
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	request.Header.Set("Accept", "application/json")
	var token struct {
		AccessToken string `json:"access_token"`
	}
	if err = api.githubJSON(request, &token); err != nil || token.AccessToken == "" {
		return githubUser{}, fmt.Errorf("GitHub token exchange failed")
	}
	request, err = http.NewRequestWithContext(ctx, http.MethodGet, "https://api.github.com/user", nil)
	if err != nil {
		return githubUser{}, err
	}
	request.Header.Set("Authorization", "Bearer "+token.AccessToken)
	request.Header.Set("Accept", "application/vnd.github+json")
	var profile githubUser
	if err = api.githubJSON(request, &profile); err != nil || profile.ID < 1 || profile.Login == "" {
		return githubUser{}, fmt.Errorf("GitHub profile unavailable")
	}
	return profile, nil
}

func (api *API) githubJSON(request *http.Request, out any) error {
	response, err := api.HTTP.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("GitHub response %d", response.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(response.Body, 64<<10)).Decode(out)
}

func (api *API) logout(w http.ResponseWriter, r *http.Request) {
	if !api.checkOrigin(w, r) {
		return
	}
	_, token, err := api.user(r)
	if err == nil && token != "" {
		_, err = api.Store.DB.Exec(r.Context(), "DELETE FROM sessions WHERE token_hash=$1", digest(token))
	}
	if err != nil {
		fail(w, err)
		return
	}
	api.setCookie(w, "atlas_session", "", "/", -1)
	empty(w, r)
}
